/**
 * Procedural Web Audio synthesizer for BattleCrabs.
 * Zero external audio files needed — crisp Zelda-like cartoon SFX + gentle ocean surf!
 */
export class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private oceanGain: GainNode | null = null;
  private oceanFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
      this.startAmbientOcean();
      this.warmUpShotGraph();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.oceanGain && this.ctx) {
      this.oceanGain.gain.setTargetAtTime(this.muted ? 0 : 0.045, this.ctx.currentTime, 0.1);
    }
    return this.muted;
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private startAmbientOcean(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    this.oceanFilter = filter;

    // Slow wave LFO modulating filter frequency
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.16;
    lfoGain.gain.value = 170;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const gain = this.ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.045;
    this.oceanGain = gain;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();
    lfo.start();
  }

  /**
   * First-shot lag fix (client audio): run one silent pass through the
   * oscillator + noise + filter graph shapes a gunshot uses, so the
   * first real shot does not pay WebAudio node/graph setup cold.
   */
  private warmUpShotGraph(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const silent = this.ctx.createGain();
    silent.gain.value = 0;
    silent.connect(this.ctx.destination);
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.connect(silent);
    osc.start(now);
    osc.stop(now + 0.02);
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    noise.connect(filter);
    filter.connect(silent);
    noise.start(now);
    noise.stop(now + 0.02);
  }

  public playPistolShot(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.08, Math.min(1, volume));

    // 1. Sharp metallic flintlock hammer snap
    const snap = this.ctx.createOscillator();
    const snapG = this.ctx.createGain();
    snap.type = 'square';
    snap.frequency.setValueAtTime(1900, now);
    snap.frequency.exponentialRampToValueAtTime(420, now + 0.025);
    snapG.gain.setValueAtTime(0.18 * v, now);
    snapG.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    snap.connect(snapG);
    snapG.connect(this.ctx.destination);
    snap.start(now);
    snap.stop(now + 0.032);

    // 2. Supersonic black-powder crack + beach echo tail
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.frequency.exponentialRampToValueAtTime(210, now + 0.36);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.58 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.08 * v, now + 0.14);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.44);

    // 3. Heavy chesty flintlock punch
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(215, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    og.gain.setValueAtTime(0.55 * v, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(lp);
    lp.connect(og);
    og.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playShotgunBlast(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.1, Math.min(1, volume));

    // Massive double-barrel black-powder roar
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.55);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.75 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.14 * v, now + 0.2);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.62);

    // Sub-bass cannon boom
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.34);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    og.gain.setValueAtTime(0.7 * v, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(lp);
    lp.connect(og);
    og.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  /** Scout sniper: huge crack + long beach echo tail. */
  public playSniperShot(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.05, Math.min(1, volume));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.8);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.85 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.1 * v, now + 0.25);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 1.0);
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.4);
    og.gain.setValueAtTime(0.7 * v, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(og); og.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.47);
  }

  /** Tank M16: short automatic crack, repeats at 8/s. */
  public playM16Shot(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.05, Math.min(1, volume));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1900, now);
    filter.frequency.exponentialRampToValueAtTime(500, now + 0.09);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.34 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 0.12);
  }

  /** Assassin silenced pistol: soft thwip, only audible up close. */
  public playSilencedShot(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.03, Math.min(1, volume));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.09);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.22 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 0.11);
  }

  /** Armor absorbed a hit: metallic clink. */
  public playArmorHit(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(2600, now);
    osc.frequency.exponentialRampToValueAtTime(1700, now + 0.06);
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g); g.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.09);
  }

  /** Supply drop inbound: distant plane-ish drone + flare pop. */
  public playSupplyDrop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [392, 523.25, 659.25].forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.14;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.42);
    });
  }

  public playTreasureChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.06;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  }

  public playHitmarker(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.055);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  /** Distinct crack + high ping for a headshot, unmistakable vs hitmarker. */
  public playHeadshot(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Sharp crack
    const crack = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    crack.type = 'square';
    crack.frequency.setValueAtTime(2400, now);
    crack.frequency.exponentialRampToValueAtTime(300, now + 0.05);
    cg.gain.setValueAtTime(0.28, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    crack.connect(cg);
    cg.connect(this.ctx.destination);
    crack.start(now);
    crack.stop(now + 0.07);
    // Ringing ping on top
    const ping = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(2093, now + 0.02);
    pg.gain.setValueAtTime(0.22, now + 0.02);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    ping.connect(pg);
    pg.connect(this.ctx.destination);
    ping.start(now + 0.02);
    ping.stop(now + 0.36);
  }

  public playDryClick(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.025);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  /** Dice roll on the join screen: rattling clicks settling into a pop. */
  public playDiceRoll(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Rattle: short noise clicks, spacing widens as the die settles.
    const ticks = [0, 0.055, 0.12, 0.195, 0.285, 0.39];
    ticks.forEach((offset, i) => {
      if (!this.ctx || !this.noiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 1.6 - i * 0.12;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 2400 - i * 220;
      filter.Q.value = 2.2;
      const g = this.ctx.createGain();
      const t = now + offset;
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.ctx.destination);
      src.start(t, Math.random() * 0.5, 0.06);
    });
    // Settle pop.
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now + 0.46);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.54);
    g.gain.setValueAtTime(0.12, now + 0.46);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now + 0.46);
    osc.stop(now + 0.6);
  }

  public playReloadClick(done = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const tones = done ? [640, 1180] : [520, 410];
    tones.forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.075;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.15, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.08);
    });
  }

  public playDamageTaken(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.24);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playHeartbeat(intensity = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.1, Math.min(0.45, intensity * 0.35));
    // Classic Call of Duty double-thump ("lub-dub")
    for (const [offset, freq] of [
      [0, 68],
      [0.19, 54],
    ] as const) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + offset;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 0.14);
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
    }
  }

  public playSeagullScreech(volume = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.06, Math.min(0.32, volume * 0.28));
    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1750, now);
    osc.frequency.linearRampToValueAtTime(2450, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.44);

    bp.type = 'bandpass';
    bp.frequency.value = 1900;
    bp.Q.value = 3.5;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(v, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  public playKnifeSlash(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.1, Math.min(1, volume));

    // Metallic swoosh
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(900, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24 * v, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.18);

    // Crisp steel shimmer
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1550, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.11);
    og.gain.setValueAtTime(0.12 * v, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(og);
    og.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playJump(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + 0.14);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playRoll(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1150, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.3);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    noise.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.34);
  }

  public playSandScoop(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  public playBuryDone(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  public playKill(isPlayerKill: boolean, isSelfKiller: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Visceral shell-shatter CRUNCH + wet splat
    if (this.noiseBuffer) {
      const crunch = this.ctx.createBufferSource();
      crunch.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(980, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + 0.18);
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(isSelfKiller ? 0.38 : 0.18, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      crunch.connect(bp);
      bp.connect(cg);
      cg.connect(this.ctx.destination);
      crunch.start(now);
      crunch.stop(now + 0.22);
    }

    const pop = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    pop.type = 'sawtooth';
    pop.frequency.setValueAtTime(310, now);
    pop.frequency.exponentialRampToValueAtTime(58, now + 0.15);
    pg.gain.setValueAtTime(isSelfKiller ? 0.26 : 0.12, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    pop.connect(pg);
    pg.connect(this.ctx.destination);
    pop.start(now);
    pop.stop(now + 0.18);

    if (isSelfKiller && isPlayerKill) {
      // Joyful Zelda-style rupee/victory chime for eliminating a real player!
      const notes = [587.33, 739.99, 880, 1174.66];
      notes.forEach((f, idx) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        const t = now + 0.05 + idx * 0.075;
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.17, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.3);
      });
    }
  }

  /** Coconut bomb explosion: crack + deep boom + sub + rumble/crackle tail. */
  public playExplosion(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.08, Math.min(1, volume));
    // Initial crack: bright transient so the blast reads instantly.
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'highpass';
    crackFilter.frequency.value = 1400;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.55 * v, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    crack.connect(crackFilter); crackFilter.connect(cg); cg.connect(this.ctx.destination);
    crack.start(now); crack.stop(now + 0.18);
    // Main boom body.
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4200, now);
    filter.frequency.exponentialRampToValueAtTime(70, now + 1.3);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(1.15 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.16 * v, now + 0.45);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 1.95);
    // Sub thump you feel more than hear.
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, now);
    osc.frequency.exponentialRampToValueAtTime(20, now + 0.9);
    og.gain.setValueAtTime(1.05 * v, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    osc.connect(og); og.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 1.02);
    // Debris crackle tail: a few short filtered noise pops.
    for (let i = 0; i < 5; i++) {
      const t = now + 0.25 + i * 0.22 + Math.random() * 0.1;
      const pop = this.ctx.createBufferSource();
      pop.buffer = this.noiseBuffer;
      const pf = this.ctx.createBiquadFilter();
      pf.type = 'bandpass';
      pf.frequency.value = 700 + Math.random() * 1600;
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(0.1 * v * (1 - i / 6), t);
      pg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      pop.connect(pf); pf.connect(pg); pg.connect(this.ctx.destination);
      pop.start(t); pop.stop(t + 0.1);
    }
  }

  /**
   * Concussion muffle: duck + lowpass the ambient ocean while the local
   * player is rattled by a coconut blast. intensity 0..1, 0 restores.
   */
  public setConcussionMuffle(intensity: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const k = Math.max(0, Math.min(1, intensity));
    if (this.oceanFilter) {
      this.oceanFilter.frequency.setTargetAtTime(340 - 230 * k, t, 0.25);
    }
    if (this.oceanGain) {
      this.oceanGain.gain.setTargetAtTime(this.muted ? 0 : 0.045 * (1 - 0.65 * k), t, 0.25);
    }
  }

  /** Tinnitus ring after a close coconut blast, decaying over ~4s. */
  public playConcussionRing(intensity: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.05, Math.min(1, intensity));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(4200, now);
    osc.frequency.exponentialRampToValueAtTime(3100, now + 3.6);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.055 * v, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 4.2);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 4.3);
    // Dull thump under the ring.
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(72, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.8);
    sg.gain.setValueAtTime(0.35 * v, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    sub.connect(sg);
    sg.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.95);
  }

  /** Smoke bomb hiss. */
  public playSmokeHiss(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.05, Math.min(0.5, volume * 0.4));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 3800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(v, now + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
    noise.connect(filter); filter.connect(g); g.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 1.7);
  }

  public playThrowWhoosh(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(1800, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    noise.connect(filter); filter.connect(g); g.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 0.24);
  }

  /** Cinematic join: long camera-swoop whoosh (bandpass sweep down). */
  public playCinematicWhoosh(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 2.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.22, now + 0.5);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.6);
    noise.connect(filter); filter.connect(g); g.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 2.7);
  }

  /** Cinematic join: BATTLECRABS title slam sting (low boom + brass hit). */
  public playTitleSting(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const boom = this.ctx.createOscillator();
    const boomG = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(120, now);
    boom.frequency.exponentialRampToValueAtTime(38, now + 0.7);
    boomG.gain.setValueAtTime(0.5, now);
    boomG.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    boom.connect(boomG); boomG.connect(this.ctx.destination);
    boom.start(now); boom.stop(now + 0.85);
    [196, 261.63, 392, 523.25].forEach((f) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(0.07, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(now); osc.stop(now + 0.95);
    });
  }

  /** Cinematic join: canopy flutter while descending. */
  public playParachuteFlutter(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    const lfo = this.ctx.createOscillator();
    const lfoG = this.ctx.createGain();
    lfo.frequency.value = 11;
    lfoG.gain.value = 0.05;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.09, now + 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, now + 3.4);
    lfo.connect(lfoG); lfoG.connect(g.gain);
    noise.connect(filter); filter.connect(g); g.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 3.5);
    lfo.start(now); lfo.stop(now + 3.5);
  }

  /** Cinematic join: soft sand landing thump. */
  public playLandingThump(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.28);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g); g.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.35);
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.2, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 0.25);
  }

  /** Coconut cook tick; urgency 0..1 raises pitch as the 3s fuse burns. */
  public playCookTick(urgency: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1150 + urgency * 950, now);
    g.gain.setValueAtTime(0.05 + urgency * 0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g); g.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.06);
  }

  /** Killstreak fanfare; pitch climbs with the streak. */
  public playStreak(streak: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const base = 523.25 * Math.pow(1.122, Math.min(6, streak - 2));
    [1, 1.25, 1.5, 2].forEach((mult, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      const t = now + i * 0.07;
      osc.frequency.setValueAtTime(base * mult, t);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.24);
    });
  }

  /** Round-end / King Crab fanfare. */
  public playFanfare(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [392, 523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    notes.forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.13;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.42);
    });
  }

  public playCountdownTick(final: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(final ? 1320 : 880, now);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (final ? 0.4 : 0.12));
    osc.connect(g); g.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.42);
  }

  /** Golden crab sparkle chime. */
  public playGoldenChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [1318.5, 1568, 2093].forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.09;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.52);
    });
  }

  /** Proximity taunt squeak; each taunt has its own pitch contour. */
  public playTauntSqueak(idx: number, volume = 1): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.04, Math.min(0.3, volume * 0.26));
    const contours: Array<[number, number, number]> = [
      [900, 1400, 700],
      [1200, 800, 1600],
      [700, 1100, 1500],
      [1500, 1100, 1900],
    ];
    const [f0, f1, f2] = contours[Math.max(0, Math.min(3, idx))];
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1600;
    bp.Q.value = 2.2;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.linearRampToValueAtTime(f1, now + 0.09);
    osc.frequency.linearRampToValueAtTime(f2, now + 0.18);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(v, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(bp); bp.connect(g); g.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.24);
  }

  /** Kraken warning rumble: sub-bass swell + bubbling. */
  public playKrakenRumble(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.1, Math.min(1, volume));
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(38, now);
    osc.frequency.linearRampToValueAtTime(64, now + 0.85);
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.55 * v, now + 0.6);
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    osc.connect(og); og.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 1.1);
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.linearRampToValueAtTime(720, now + 0.85);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.3 * v, now + 0.7);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 1.05);
  }

  /** Parrot snitch squawk: harsh double screech, pitch wobbles per call. */
  public playParrotSquawk(volume = 1): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.03, Math.min(0.32, volume * 0.3));
    const base = 2100 + Math.random() * 700;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.16;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 0.55, t + 0.13);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2600;
      bp.Q.value = 1.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(v, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.connect(bp); bp.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.17);
    }
  }

  /** Devil transformation sting: detuned low brass-ish growl. */
  public playDevilSting(volume = 1): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.05, Math.min(0.5, volume * 0.45));
    for (const freq of [98, 104, 147]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 1.6, now);
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.55);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(900, now);
      lp.frequency.exponentialRampToValueAtTime(240, now + 0.8);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(v / 3, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      osc.connect(lp); lp.connect(g); g.connect(this.ctx.destination);
      osc.start(now); osc.stop(now + 1.0);
    }
  }

  /** Tentacle slap: huge wet splash + deep thump. */
  public playKrakenSlap(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.08, Math.min(1, volume));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.7);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.85 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 0.9);
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(96, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.5);
    og.gain.setValueAtTime(0.8 * v, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(og); og.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.62);
  }

  /** Meaty shell crack layered by damage (limb tick -> body crunch). */
  public playShellCrack(damage: number): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const k = Math.max(0.25, Math.min(1, damage / 50));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900 + k * 1400, now);
    bp.frequency.exponentialRampToValueAtTime(300, now + 0.09);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.34 * k, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    noise.connect(bp); bp.connect(g); g.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 0.12);
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160 + k * 80, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.13);
    og.gain.setValueAtTime(0.36 * k, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(og); og.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.16);
  }

  /** Kill confirm: deep thunk + bright tick; headshot adds the ping. */
  public playKillConfirm(headshot = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.22);
    g.gain.setValueAtTime(0.5, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g); g.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.28);
    const tick = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime(headshot ? 2093 : 1568, now + 0.03);
    tg.gain.setValueAtTime(0.2, now + 0.03);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    tick.connect(tg); tg.connect(this.ctx.destination);
    tick.start(now + 0.03); tick.stop(now + 0.32);
  }

  /** Supersonic crack of a bullet passing close by your shell. */
  public playBulletCrack(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.05, Math.min(0.5, volume * 0.45));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3200, now);
    hp.frequency.exponentialRampToValueAtTime(900, now + 0.07);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(v, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    noise.connect(hp); hp.connect(g); g.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 0.1);
  }

  /** Surface footsteps: sand shuffle, grass rustle, rock tap, wood knock, splash. */
  public playFootstep(surface: 'sand' | 'grass' | 'rock' | 'wood' | 'water', volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.02, Math.min(0.22, volume * 0.16));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    if (surface === 'water') {
      f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.8;
    } else if (surface === 'grass') {
      f.type = 'highpass'; f.frequency.value = 2600;
    } else if (surface === 'rock') {
      f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 4;
    } else if (surface === 'wood') {
      f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 3;
    } else {
      f.type = 'lowpass'; f.frequency.value = 650;
    }
    g.gain.setValueAtTime(v, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (surface === 'water' ? 0.16 : 0.09));
    noise.connect(f); f.connect(g); g.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 0.18);
  }


  /** Golden crab sparkle: proximity 0..1 raises pitch + volume. */
  public playGoldenSparkle(proximity: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const k = Math.max(0, Math.min(1, proximity));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1400 + k * 1600 + Math.random() * 300, now);
    g.gain.setValueAtTime(0.02 + k * 0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g); g.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.24);
  }

  /** Final minute horn: rising two-tone arcade alarm. */
  public playFinalMinute(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [523, 659, 784].forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.13;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.36);
    });
  }

  /** Volcano warning: deep earth rumble swelling over ~3s. */
  public playVolcanoRumble(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.1, Math.min(1, volume));
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(30, now);
    osc.frequency.linearRampToValueAtTime(52, now + 2.7);
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.75 * v, now + 2.4);
    og.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
    osc.connect(og); og.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 3.3);
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(120, now);
    filter.frequency.linearRampToValueAtTime(420, now + 2.8);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.42 * v, now + 2.5);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 3.3);
  }

  /** Volcano eruption: huge distant boom + roaring ash column. */
  public playVolcanoEruption(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.1, Math.min(1, volume));
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, now);
    filter.frequency.exponentialRampToValueAtTime(60, now + 2.6);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(1.25 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.3 * v, now + 1.1);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 3.6);
    noise.connect(filter); filter.connect(ng); ng.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 3.7);
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(88, now);
    osc.frequency.exponentialRampToValueAtTime(18, now + 1.8);
    og.gain.setValueAtTime(1.1 * v, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
    osc.connect(og); og.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 2.1);
  }

  /** Falling lava rock whistle; urgency 0..1 raises pitch as it nears. */
  public playVolcanoWhistle(volume = 1, urgency = 0.5): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.03, Math.min(0.4, volume * 0.34));
    const k = Math.max(0, Math.min(1, urgency));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(650 + k * 500, now);
    osc.frequency.exponentialRampToValueAtTime(1500 + k * 900, now + 0.55);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(v, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    osc.connect(g); g.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.65);
  }

  /** Konami / DEAL WITH IT: descending chiptune sting. */
  public playKonamiSting(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      const t = now + i * 0.09;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.32);
    });
    // Low thump under the final note: sunglasses have landed.
    const boom = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(140, now + 0.27);
    boom.frequency.exponentialRampToValueAtTime(45, now + 0.7);
    bg.gain.setValueAtTime(0.4, now + 0.27);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    boom.connect(bg); bg.connect(this.ctx.destination);
    boom.start(now + 0.27); boom.stop(now + 0.8);
  }

  private raveNodes: { stop: () => void } | null = null;

  /** Crab Rave beat loop: four-on-the-floor kick + offbeat hats + bass. */
  public startRaveBeat(durationMs: number): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    this.stopRaveBeat();
    const ctx = this.ctx;
    const start = ctx.currentTime + 0.05;
    const beatSec = 60 / 132; // 132 BPM
    const beats = Math.floor(durationMs / 1000 / beatSec);
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, start);
    master.gain.exponentialRampToValueAtTime(0.5, start + 0.4);
    master.gain.setValueAtTime(0.5, start + durationMs / 1000 - 0.8);
    master.gain.exponentialRampToValueAtTime(0.0001, start + durationMs / 1000);
    master.connect(ctx.destination);
    const bassNotes = [55, 55, 65.41, 49]; // A1 A1 C2 G1 loop
    for (let i = 0; i < beats; i++) {
      const t = start + i * beatSec;
      // Kick
      const kick = ctx.createOscillator();
      const kg = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(150, t);
      kick.frequency.exponentialRampToValueAtTime(42, t + 0.16);
      kg.gain.setValueAtTime(0.85, t);
      kg.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      kick.connect(kg); kg.connect(master);
      kick.start(t); kick.stop(t + 0.25);
      // Offbeat hat
      const hat = ctx.createBufferSource();
      hat.buffer = this.noiseBuffer;
      const hf = ctx.createBiquadFilter();
      hf.type = 'highpass';
      hf.frequency.value = 7000;
      const hg = ctx.createGain();
      const ht = t + beatSec / 2;
      hg.gain.setValueAtTime(0.16, ht);
      hg.gain.exponentialRampToValueAtTime(0.001, ht + 0.07);
      hat.connect(hf); hf.connect(hg); hg.connect(master);
      hat.start(ht); hat.stop(ht + 0.09);
      // Bass eighth notes
      for (let e = 0; e < 2; e++) {
        const bt = t + (e * beatSec) / 2;
        const bass = ctx.createOscillator();
        const bg2 = ctx.createGain();
        bass.type = 'sawtooth';
        bass.frequency.setValueAtTime(bassNotes[Math.floor(i / 2) % 4] * 2, bt);
        const bf = ctx.createBiquadFilter();
        bf.type = 'lowpass';
        bf.frequency.value = 420;
        bg2.gain.setValueAtTime(0.14, bt);
        bg2.gain.exponentialRampToValueAtTime(0.001, bt + beatSec / 2);
        bass.connect(bf); bf.connect(bg2); bg2.connect(master);
        bass.start(bt); bass.stop(bt + beatSec / 2 + 0.02);
      }
    }
    this.raveNodes = {
      stop: () => {
        try { master.disconnect(); } catch { /* already gone */ }
      },
    };
  }

  public stopRaveBeat(): void {
    this.raveNodes?.stop();
    this.raveNodes = null;
  }

  /** Press F: sad trombone wah-wah-wah-waaah. */
  public playSadTrombone(volume = 1): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes: Array<[number, number, number]> = [
      // [freq, startOffset, dur]
      [233.08, 0, 0.34], [220, 0.36, 0.34], [207.65, 0.72, 0.34], [196, 1.08, 0.95],
    ];
    for (const [f, off, dur] of notes) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      // The wah: pitch sags at the end of each note.
      osc.frequency.setValueAtTime(f, now + off);
      osc.frequency.setValueAtTime(f, now + off + dur * 0.55);
      osc.frequency.exponentialRampToValueAtTime(f * 0.94, now + off + dur);
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.exponentialRampToValueAtTime(0.16 * volume, now + off + 0.06);
      g.gain.setValueAtTime(0.16 * volume, now + off + dur - 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + off + dur);
      osc.connect(filter); filter.connect(g); g.connect(this.ctx.destination);
      osc.start(now + off); osc.stop(now + off + dur + 0.05);
    }
  }

  /** Golden toilet flush: noise whoosh + bubbling glug + sparkle. */
  public playRoyalFlush(volume = 1): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(500, now);
    filter.frequency.exponentialRampToValueAtTime(1800, now + 0.5);
    filter.frequency.exponentialRampToValueAtTime(350, now + 1.6);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.34 * volume, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
    noise.connect(filter); filter.connect(g); g.connect(this.ctx.destination);
    noise.start(now); noise.stop(now + 1.85);
    // Glug-glug bubbles as the bowl refills.
    [0.9, 1.15, 1.45].forEach((off, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320 - i * 60, now + off);
      osc.frequency.exponentialRampToValueAtTime(140, now + off + 0.16);
      og.gain.setValueAtTime(0.12 * volume, now + off);
      og.gain.exponentialRampToValueAtTime(0.001, now + off + 0.2);
      osc.connect(og); og.connect(this.ctx.destination);
      osc.start(now + off); osc.stop(now + off + 0.22);
    });
    // Royal sparkle arpeggio.
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + 0.55 + i * 0.11;
      osc.frequency.setValueAtTime(f, t);
      og.gain.setValueAtTime(0.13 * volume, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      osc.connect(og); og.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.55);
    });
  }
}
