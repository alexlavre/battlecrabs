import {
  GAME_CONSTANTS,
  voiceGain,
  voiceLowpassHz,
  voicePan,
} from '../shared/constants';
import type {
  ClientMessage,
  VoiceIceCandidate,
  VoiceIceServer,
  VoiceSignalKind,
} from '../shared/protocol';

/**
 * Proximity voice chat: WebRTC peer mesh + push-to-talk.
 *
 * Audio is peer-to-peer and never touches the game server; the
 * existing WebSocket only relays offer/answer/ICE signaling (the
 * server stamps the sender, validates the recipient, and caps
 * sizes/rates). Each client keeps at most VOICE_PEER_LIMIT (8)
 * nearest peers — that is the scaling limit of a mesh: every peer
 * costs one upload stream, so beyond ~8 nearby talkers an SFU
 * (mediasoup/LiveKit) would be the next step, not more mesh.
 *
 * Privacy: the microphone is requested only on the first
 * push-to-talk press (or the explicit Enable button), and the mic
 * track is enabled only while PTT is held and the crab is alive.
 * Nothing is recorded or stored anywhere.
 *
 * NAT: public STUN by default. Strict/symmetric NATs (some mobile
 * carriers, corporate networks) cannot connect peer-to-peer and
 * need a TURN relay, configured server-side via TURN_URL /
 * TURN_USERNAME / TURN_CREDENTIAL env vars and handed to clients in
 * the welcome message. Without TURN those pairs simply stay silent.
 */

export type VoiceMicState =
  | 'off' // never requested
  | 'requesting'
  | 'ready' // granted; track live but enabled only while PTT held
  | 'denied'
  | 'unsupported'
  | 'error';

export interface VoiceUiState {
  micState: VoiceMicState;
  pttHeld: boolean;
  speaking: boolean;
  hearMuted: boolean;
  peerCount: number;
  connectedPeers: number;
}

export interface VoicePeerPosition {
  id: string;
  x: number;
  z: number;
  alive: boolean;
  burrowed: boolean;
}

export interface VoiceSpatialState {
  selfX: number;
  selfZ: number;
  camYaw: number;
  selfAlive: boolean;
  selfBurrowed: boolean;
  peers: VoicePeerPosition[];
}

interface VoiceCallbacks {
  send: (msg: ClientMessage) => void;
  onState: (state: VoiceUiState) => void;
  onError: (message: string) => void;
}

interface PeerConn {
  id: string;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  needsNegotiation: boolean;
  pendingIce: VoiceIceCandidate[];
  lastDesiredAt: number;
  lastIceRestartAt: number;
  disconnectTimer: number | null;
  // Remote audio graph (created on first track).
  stream: MediaStream | null;
  audioEl: HTMLAudioElement | null;
  source: MediaStreamAudioSourceNode | null;
  filter: BiquadFilterNode | null;
  gain: GainNode | null;
  panner: StereoPannerNode | null;
}

/**
 * Pick which peers to keep connected: nearest alive players inside
 * the connect radius, existing peers kept out to the (larger)
 * disconnect radius for hysteresis, hard-capped at the peer limit.
 * Pure function, unit-tested.
 */
export function selectVoicePeers(
  candidates: Array<{ id: string; dist: number; alive: boolean }>,
  existingIds: ReadonlySet<string>,
  limit: number = GAME_CONSTANTS.VOICE_PEER_LIMIT
): string[] {
  const eligible = candidates.filter(
    (c) =>
      Number.isFinite(c.dist) &&
      (c.dist <= GAME_CONSTANTS.VOICE_CONNECT_DISTANCE ||
        (existingIds.has(c.id) && c.dist <= GAME_CONSTANTS.VOICE_DISCONNECT_DISTANCE))
  );
  eligible.sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return a.dist - b.dist;
  });
  return eligible.slice(0, limit).map((c) => c.id);
}

const HEAR_MUTED_KEY = 'battlecrabs.voiceHearMuted';

export class VoiceChat {
  private readonly callbacks: VoiceCallbacks;
  private selfId: string | null = null;
  private iceServers: VoiceIceServer[] = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  private roster = new Set<string>();
  private readonly peers = new Map<string, PeerConn>();

  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private hearMuted = false;

  private micStream: MediaStream | null = null;
  private micTrack: MediaStreamTrack | null = null;
  private micState: VoiceMicState = 'off';
  private micRequest: Promise<boolean> | null = null;
  private pttHeld = false;
  private canSpeak = false;
  private speaking = false;
  private speakingHeartbeat: number | null = null;
  private errorShownAt = 0;
  private disposed = false;

  constructor(callbacks: VoiceCallbacks) {
    this.callbacks = callbacks;
    try {
      this.hearMuted = localStorage.getItem(HEAR_MUTED_KEY) === '1';
    } catch {
      this.hearMuted = false;
    }
    if (typeof RTCPeerConnection === 'undefined') {
      this.micState = 'unsupported';
    }
  }

  public get state(): VoiceUiState {
    let connected = 0;
    for (const peer of this.peers.values()) {
      if (peer.pc.connectionState === 'connected') connected++;
    }
    return {
      micState: this.micState,
      pttHeld: this.pttHeld,
      speaking: this.speaking,
      hearMuted: this.hearMuted,
      peerCount: this.peers.size,
      connectedPeers: connected,
    };
  }

  private emitState(): void {
    this.callbacks.onState(this.state);
  }

  private showError(message: string): void {
    const now = performance.now();
    if (now - this.errorShownAt < 8000) return;
    this.errorShownAt = now;
    this.callbacks.onError(message);
  }

  /** Create/resume the voice AudioContext. Call from a user gesture. */
  public unlockAudio(): void {
    if (this.disposed) return;
    if (!this.audioCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.audioCtx = new AudioCtx();
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.value = this.hearMuted ? 0 : 1;
      // Soft limiter: peak gain is boosted (VOICE_PEAK_GAIN), so catch
      // loud talkers / stacked voices before they clip or distort.
      const limiter = this.audioCtx.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.knee.value = 18;
      limiter.ratio.value = 16;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      this.masterGain.connect(limiter);
      limiter.connect(this.audioCtx.destination);
      // Attach any remote streams that arrived before the context.
      for (const peer of this.peers.values()) {
        if (peer.stream && !peer.source) this.attachRemoteAudio(peer);
      }
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
  }

  /**
   * Identity from `welcome`. A new id (reconnect) invalidates every
   * peer connection, since signaling is addressed by player id.
   */
  public setSelf(id: string, iceServers?: VoiceIceServer[]): void {
    if (iceServers && iceServers.length > 0) this.iceServers = iceServers;
    if (this.selfId !== id) {
      for (const peerId of Array.from(this.peers.keys())) this.closePeer(peerId);
      this.selfId = id;
    }
    this.emitState();
  }

  /** Roster from snapshots: peers who left are closed immediately. */
  public syncRoster(ids: string[]): void {
    this.roster = new Set(ids);
    for (const peerId of Array.from(this.peers.keys())) {
      if (!this.roster.has(peerId)) this.closePeer(peerId);
    }
  }

  // ---- Push-to-talk -----------------------------------------------------

  /**
   * PTT held/released. The first press requests the microphone
   * (browser permission prompt); the track is enabled only while
   * held AND the crab can speak (alive, joined, not cinematic).
   */
  public setPtt(held: boolean): void {
    if (this.pttHeld === held) return;
    this.pttHeld = held;
    if (held) {
      this.unlockAudio();
      void this.requestMic();
    }
    this.applyMicEnabled();
    this.emitState();
  }

  /** Ghost rules: dead/cinematic crabs cannot talk. */
  public setCanSpeak(can: boolean): void {
    if (this.canSpeak === can) return;
    this.canSpeak = can;
    this.applyMicEnabled();
  }

  /** Explicit Enable button (menu/HUD): request mic without talking. */
  public async enableMic(): Promise<boolean> {
    this.unlockAudio();
    const ok = await this.requestMic();
    this.applyMicEnabled();
    this.emitState();
    return ok;
  }

  public toggleHearMuted(): boolean {
    this.hearMuted = !this.hearMuted;
    try {
      localStorage.setItem(HEAR_MUTED_KEY, this.hearMuted ? '1' : '0');
    } catch {
      // Private mode etc.: session-only mute is fine.
    }
    this.unlockAudio();
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(
        this.hearMuted ? 0 : 1,
        this.audioCtx.currentTime,
        0.03
      );
    }
    this.emitState();
    return this.hearMuted;
  }

  private async requestMic(): Promise<boolean> {
    if (this.micTrack && this.micTrack.readyState === 'live') return true;
    if (this.micRequest) return this.micRequest;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.micState = 'unsupported';
      this.showError('🎙️ Voice needs a secure context (HTTPS) and a microphone.');
      this.emitState();
      return false;
    }
    this.micState = 'requesting';
    this.emitState();
    this.micRequest = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
          video: false,
        });
        if (this.disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }
        this.micStream = stream;
        this.micTrack = stream.getAudioTracks()[0] ?? null;
        if (!this.micTrack) throw new Error('no audio track');
        this.micTrack.enabled = false; // PTT decides, never hot by default
        this.micTrack.onended = () => {
          this.micTrack = null;
          this.micStream = null;
          this.micState = 'off';
          this.applyMicEnabled();
          this.emitState();
        };
        this.micState = 'ready';
        // Hand the (disabled) track to every existing peer; enabling
        // it later is instant, no renegotiation on each PTT press.
        for (const peer of this.peers.values()) this.attachMicToPeer(peer);
        this.applyMicEnabled();
        this.emitState();
        return true;
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        this.micState = name === 'NotAllowedError' || name === 'SecurityError'
          ? 'denied'
          : 'error';
        this.showError(
          this.micState === 'denied'
            ? '🎙️ Microphone blocked. Allow mic access in the browser to talk.'
            : '🎙️ Could not open the microphone.'
        );
        this.emitState();
        return false;
      } finally {
        this.micRequest = null;
      }
    })();
    return this.micRequest;
  }

  private applyMicEnabled(): void {
    const shouldSpeak =
      this.pttHeld &&
      this.canSpeak &&
      !!this.micTrack &&
      this.micTrack.readyState === 'live';
    if (this.micTrack) this.micTrack.enabled = shouldSpeak;
    if (shouldSpeak !== this.speaking) {
      this.speaking = shouldSpeak;
      this.callbacks.send({ type: 'voice_state', speaking: shouldSpeak });
      if (this.speakingHeartbeat !== null) {
        clearInterval(this.speakingHeartbeat);
        this.speakingHeartbeat = null;
      }
      if (shouldSpeak) {
        // Server indicator expires in 1.6s; heartbeat while held so
        // a lost release packet can never leave a stuck 🎙️.
        this.speakingHeartbeat = window.setInterval(() => {
          if (this.speaking) {
            this.callbacks.send({ type: 'voice_state', speaking: true });
          }
        }, 700);
      }
      this.emitState();
    }
  }

  // ---- Peer lifecycle ---------------------------------------------------

  /**
   * Called on every snapshot (20Hz): choose the nearest peers,
   * connect/close as needed, and update spatial gain/pan/filter.
   */
  public updateSpatial(spatial: VoiceSpatialState): void {
    if (!this.selfId || this.disposed) return;
    const byId = new Map(spatial.peers.map((p) => [p.id, p]));
    const candidates = spatial.peers
      .filter((p) => p.id !== this.selfId && this.roster.has(p.id))
      .map((p) => ({
        id: p.id,
        dist: Math.hypot(p.x - spatial.selfX, p.z - spatial.selfZ),
        alive: p.alive,
      }));
    const desired = new Set(
      selectVoicePeers(candidates, new Set(this.peers.keys()))
    );
    const now = performance.now();

    for (const id of desired) {
      const existing = this.peers.get(id);
      if (existing) existing.lastDesiredAt = now;
      else if (this.peers.size < GAME_CONSTANTS.VOICE_PEER_LIMIT) {
        this.createPeer(id);
      }
    }
    // Close peers that fell out of the desired set: immediately when
    // the cap needs the slot, otherwise after a grace period so
    // boundary flapping does not churn connections.
    for (const peer of Array.from(this.peers.values())) {
      if (desired.has(peer.id)) continue;
      const capPressure =
        this.peers.size >= GAME_CONSTANTS.VOICE_PEER_LIMIT &&
        Array.from(desired).some((id) => !this.peers.has(id));
      if (capPressure || now - peer.lastDesiredAt > 5000) {
        this.closePeer(peer.id);
      }
    }

    // Spatial audio per connected peer.
    if (this.audioCtx) {
      const t = this.audioCtx.currentTime;
      for (const peer of this.peers.values()) {
        if (!peer.gain) continue;
        const pos = byId.get(peer.id);
        if (!pos) {
          peer.gain.gain.setTargetAtTime(0, t, 0.05);
          continue;
        }
        const dx = pos.x - spatial.selfX;
        const dz = pos.z - spatial.selfZ;
        const dist = Math.hypot(dx, dz);
        const gain = voiceGain(dist, pos.alive, spatial.selfAlive);
        peer.gain.gain.setTargetAtTime(gain, t, 0.06);
        if (peer.panner) {
          peer.panner.pan.setTargetAtTime(voicePan(dx, dz, spatial.camYaw), t, 0.06);
        }
        if (peer.filter) {
          peer.filter.frequency.setTargetAtTime(
            voiceLowpassHz(dist, pos.burrowed, spatial.selfBurrowed),
            t,
            0.08
          );
        }
      }
    }
  }

  private createPeer(id: string): PeerConn | null {
    if (!this.selfId || this.peers.has(id)) return this.peers.get(id) ?? null;
    if (this.peers.size >= GAME_CONSTANTS.VOICE_PEER_LIMIT) return null;
    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: this.iceServers });
    } catch {
      this.showError('🎙️ Voice chat is not supported in this browser.');
      return null;
    }
    const peer: PeerConn = {
      id,
      pc,
      // Perfect negotiation: the lexicographically smaller id is the
      // impolite initiator; the other rolls back on offer collision.
      polite: this.selfId > id,
      makingOffer: false,
      ignoreOffer: false,
      needsNegotiation: false,
      pendingIce: [],
      lastDesiredAt: performance.now(),
      lastIceRestartAt: 0,
      disconnectTimer: null,
      stream: null,
      audioEl: null,
      source: null,
      filter: null,
      gain: null,
      panner: null,
    };
    this.peers.set(id, peer);

    // One audio m-line from birth: recvonly until the mic is granted,
    // then the same transceiver upgrades to sendrecv. Receiving works
    // before ever granting mic permission.
    pc.addTransceiver('audio', { direction: 'recvonly' });
    if (this.micTrack) this.attachMicToPeer(peer);

    pc.onnegotiationneeded = () => {
      // Only the initiator makes the first offer; after a remote
      // description exists either side may renegotiate (mic upgrade,
      // ICE restart) under perfect-negotiation glare handling.
      if (!peer.polite || pc.remoteDescription) {
        void this.makeOffer(peer);
      } else {
        peer.needsNegotiation = true;
      }
    };
    pc.onicecandidate = (ev) => {
      this.callbacks.send({
        type: 'voice_signal',
        to: id,
        kind: 'ice',
        candidate: ev.candidate
          ? {
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid,
              sdpMLineIndex: ev.candidate.sdpMLineIndex,
              usernameFragment: ev.candidate.usernameFragment ?? null,
            }
          : null,
      });
    };
    pc.ontrack = (ev) => {
      peer.stream = ev.streams[0] ?? new MediaStream([ev.track]);
      this.attachRemoteAudio(peer);
      this.emitState();
    };
    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      if (state === 'connected' || state === 'completed') {
        if (peer.disconnectTimer !== null) {
          clearTimeout(peer.disconnectTimer);
          peer.disconnectTimer = null;
        }
      } else if (state === 'disconnected') {
        if (peer.disconnectTimer === null) {
          peer.disconnectTimer = window.setTimeout(() => {
            peer.disconnectTimer = null;
            if (pc.iceConnectionState === 'disconnected') this.restartIce(peer);
          }, 8000);
        }
      } else if (state === 'failed') {
        this.restartIce(peer);
      }
      this.emitState();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.restartIce(peer);
      this.emitState();
    };
    this.emitState();
    return peer;
  }

  private attachMicToPeer(peer: PeerConn): void {
    if (!this.micTrack || !this.micStream) return;
    const transceiver = peer.pc
      .getTransceivers()
      .find((tr) => tr.receiver.track?.kind === 'audio' || tr.sender.track?.kind === 'audio');
    if (transceiver) {
      if (transceiver.sender.track !== this.micTrack) {
        void transceiver.sender.replaceTrack(this.micTrack);
      }
      if (transceiver.direction !== 'sendrecv') {
        transceiver.direction = 'sendrecv'; // triggers renegotiation
      }
    } else {
      peer.pc.addTrack(this.micTrack, this.micStream);
    }
  }

  private async makeOffer(peer: PeerConn): Promise<void> {
    const pc = peer.pc;
    if (pc.signalingState !== 'stable' || peer.makingOffer) {
      peer.needsNegotiation = true;
      return;
    }
    try {
      peer.makingOffer = true;
      peer.needsNegotiation = false;
      await pc.setLocalDescription();
      if (!pc.localDescription) return;
      this.callbacks.send({
        type: 'voice_signal',
        to: peer.id,
        kind: 'offer',
        sdp: pc.localDescription.sdp,
      });
    } catch {
      // Closed mid-offer etc.; ICE restart / re-desire will retry.
    } finally {
      peer.makingOffer = false;
    }
  }

  private restartIce(peer: PeerConn): void {
    const now = performance.now();
    if (now - peer.lastIceRestartAt < 6000) return;
    peer.lastIceRestartAt = now;
    try {
      peer.pc.restartIce();
    } catch {
      // Older Safari: close and let updateSpatial recreate if desired.
      this.closePeer(peer.id);
    }
  }

  /** Incoming signaling relayed by the server (sender already stamped). */
  public async handleSignal(
    from: string,
    kind: VoiceSignalKind,
    sdp?: string,
    candidate?: VoiceIceCandidate | null
  ): Promise<void> {
    // No roster check here: the server already validated the sender
    // is joined and stamped the id, and an offer can legitimately
    // arrive a tick before our first roster snapshot.
    if (!this.selfId || from === this.selfId) return;
    let peer = this.peers.get(from);
    if (!peer) {
      // The other side wants us (their nearest-8 includes us). Accept
      // subject to our own cap; beyond it we simply stay silent.
      peer = this.createPeer(from) ?? undefined;
      if (!peer) return;
    }
    const pc = peer.pc;
    try {
      if (kind === 'offer' && sdp) {
        const collision = peer.makingOffer || pc.signalingState !== 'stable';
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) return;
        if (collision) {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription({ type: 'offer', sdp });
        await this.flushPendingIce(peer);
        if (this.micTrack) this.attachMicToPeer(peer);
        await pc.setLocalDescription();
        if (pc.localDescription) {
          this.callbacks.send({
            type: 'voice_signal',
            to: from,
            kind: 'answer',
            sdp: pc.localDescription.sdp,
          });
        }
        if (peer.needsNegotiation) void this.makeOffer(peer);
      } else if (kind === 'answer' && sdp) {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription({ type: 'answer', sdp });
          await this.flushPendingIce(peer);
          if (peer.needsNegotiation) void this.makeOffer(peer);
        }
      } else if (kind === 'ice') {
        if (candidate === null || candidate === undefined) return;
        if (!pc.remoteDescription) {
          if (peer.pendingIce.length < 64) peer.pendingIce.push(candidate);
          return;
        }
        await pc.addIceCandidate(candidate);
      }
    } catch {
      // Stale/duplicate signaling is normal during renegotiation.
    }
  }

  private async flushPendingIce(peer: PeerConn): Promise<void> {
    const queued = peer.pendingIce.splice(0);
    for (const candidate of queued) {
      try {
        await peer.pc.addIceCandidate(candidate);
      } catch {
        // Candidate for a superseded ufrag; harmless.
      }
    }
  }

  private attachRemoteAudio(peer: PeerConn): void {
    if (!peer.stream) return;
    if (!peer.audioEl) {
      // A muted media element keeps the WebRTC stream flowing in
      // Chrome/Safari while WebAudio does the spatial processing.
      const el = document.createElement('audio');
      el.autoplay = true;
      // Volume 0 rather than muted: some browsers (iOS Safari) only
      // feed the WebAudio graph while the element is audibly playing.
      el.volume = 0;
      el.setAttribute('playsinline', '');
      el.className = 'voice-audio';
      el.srcObject = peer.stream;
      document.body.appendChild(el);
      peer.audioEl = el;
      void el.play().catch(() => undefined);
    } else if (peer.audioEl.srcObject !== peer.stream) {
      peer.audioEl.srcObject = peer.stream;
      void peer.audioEl.play().catch(() => undefined);
    }
    if (!this.audioCtx || !this.masterGain || peer.source) return;
    const ctx = this.audioCtx;
    peer.source = ctx.createMediaStreamSource(peer.stream);
    peer.filter = ctx.createBiquadFilter();
    peer.filter.type = 'lowpass';
    peer.filter.frequency.value = 16000;
    peer.gain = ctx.createGain();
    peer.gain.gain.value = 0; // spatial update raises it next snapshot
    if (typeof ctx.createStereoPanner === 'function') {
      peer.panner = ctx.createStereoPanner();
      peer.source.connect(peer.filter);
      peer.filter.connect(peer.gain);
      peer.gain.connect(peer.panner);
      peer.panner.connect(this.masterGain);
    } else {
      peer.source.connect(peer.filter);
      peer.filter.connect(peer.gain);
      peer.gain.connect(this.masterGain);
    }
  }

  private closePeer(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    if (peer.disconnectTimer !== null) clearTimeout(peer.disconnectTimer);
    try {
      peer.source?.disconnect();
      peer.filter?.disconnect();
      peer.gain?.disconnect();
      peer.panner?.disconnect();
    } catch {
      // Already disconnected.
    }
    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
      peer.audioEl.remove();
    }
    peer.pc.onnegotiationneeded = null;
    peer.pc.onicecandidate = null;
    peer.pc.ontrack = null;
    peer.pc.oniceconnectionstatechange = null;
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    this.emitState();
  }

  public dispose(): void {
    this.disposed = true;
    this.pttHeld = false;
    this.canSpeak = false;
    this.applyMicEnabled();
    for (const id of Array.from(this.peers.keys())) this.closePeer(id);
    if (this.speakingHeartbeat !== null) clearInterval(this.speakingHeartbeat);
    this.micTrack?.stop();
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micTrack = null;
    this.micStream = null;
    if (this.audioCtx) void this.audioCtx.close().catch(() => undefined);
    this.audioCtx = null;
    this.masterGain = null;
  }
}
