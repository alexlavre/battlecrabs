import * as THREE from 'three';
import { CRAB_CLASSES, GAME_CONSTANTS, MUTATORS, PARROT_SQUAWKS, TAUNTS, classCooldownMs, classSpeedMultiplier, concussionEnvelope, clampCoconutTarget, concussionIntensity, solveTargetedThrow } from '../../shared/constants';
import type { CrabClassId } from '../../shared/constants';
import { ANIMAL_NAMES } from '../../shared/protocol';
import type {
  AmmoBoxSnapshot,
  AnimalSnapshot,
  CigarettePackSnapshot,
  CrabSnapshot,
  GameEffectEvent,
  LeaderboardEntry,
  MemeSnapshot,
  ParrotSnapshot,
  PredatorSeagullSnapshot,
  ProjectileSnapshot,
  RosterEntry,
  RoundState,
  SelfPlayerState,
  SmokeCloudSnapshot,
  VolcanoSnapshot,
  ServerMessage,
  ShotgunPickupSnapshot,
  SupplyDropSnapshot,
} from '../../shared/protocol';
import { getNearbyFoodAt, getTerrainHeight, getWorldLayout, resolveWorldBoundsAndCollisions } from '../../shared/worldData';
import { SoundManager } from '../audio';
import { NetworkClient } from '../network';
import { CrabVisual } from './crabMesh';
import { createIslandVisuals, type IslandVisuals } from './island';
import { KrakenVisual } from './krakenMesh';
import { ParticleSystem } from './particles';
import { buildAmmoBoxVisual, buildCigarettePackVisual, buildCoconutPickupVisual, buildCoconutVisual, buildShotgunPickupVisual, buildSmokeBombVisual, buildSupplyCrateVisual } from './pickupsMesh';
import { createWorldEnvironment, type WorldEnvironment } from './scene';
import { ParrotVisual } from './parrotMesh';
import { PredatorSeagullVisual } from './seagullMesh';
import { WildlifeVisual } from './wildlifeMesh';
import { seagullQteFromHeight, stickSpeedFactor, stickTier, type SeagullQteState } from '../touchMath';
import { VoiceChat, type VoiceUiState } from '../voiceChat';

export interface HudUpdateData {
  connected: boolean;
  joined: boolean;
  pointerLocked: boolean;
  onlinePlayers: number;
  npcCount: number;
  self: SelfPlayerState | null;
  leaderboard: LeaderboardEntry[];
  rollReadyRatio: number;
  killedByBanner: string | null;
  killedByName: string | null;
  killedByWeapon: string | null;
  nearAmmoBox: boolean;
  nearShotgun: boolean;
  nearCoconut: boolean;
  nearCigPack: boolean;
  round: RoundState | null;
  mutatorName: string;
  mutatorDesc: string;
  crouchedInCover: boolean;
  isAiming: boolean;
  isScoping: boolean; // Scout scope overlay up
  nearSupplyDrop: boolean;
  staminaRatio: number; // 0..1
  isSprinting: boolean;
  concussionIntensity: number; // 0..1 current (enveloped) blast dizziness
  concussionRemainingMs: number;
  coconutAiming: boolean; // holding [H], trajectory preview up
  coconutCookRemainingMs: number; // ms until it explodes in hand
  eatingFood: 'seaweed' | 'starfish' | null;
  cinematicActive: boolean; // initial-join cinematic: HUD hidden, letterbox up
  cinematicTitle: boolean; // title slam phase of the cinematic
  // Touch context INTERACT button (mirrors handleInteractPress priority).
  touchInteractLabel: string;
  touchInteractEnabled: boolean;
  touchInteractProgress: number; // 0..1 hold-channel progress
  voice: VoiceUiState;
  voiceSpeakingIds: string[];
}

/** Discrete actions the touch layer can synthesize (phase 1 + coconut). */
export type TouchAction =
  | 'fire'
  | 'ads'
  | 'roll'
  | 'jump'
  | 'interact'
  | 'burrow'
  | 'reload'
  | 'coconut'
  | 'voice'; // hold-to-talk mic button

export interface EngineCallbacks {
  onHudUpdate: (data: HudUpdateData) => void;
  onFeedEvent: (text: string, highlight: 'player' | 'npc' | 'info') => void;
  onBigBanner: (title: string, subtitle: string, kind: 'victory' | 'danger' | 'stealth') => void;
  onRecoilKick: () => void;
  onHitmarker: (isPlayer: boolean, headshot?: boolean) => void;
  onDamageFlash: () => void;
  onSeagullThreat: (active: boolean, angleRad: number, isBurrowed: boolean, qte?: SeagullQteState | null) => void;
  onToggleHelp: () => void;
  onRoundEnd: (winnerName: string | null, standings: LeaderboardEntry[], roundNumber: number) => void;
  onKarmaPopup: (delta: number) => void; // animal/coffee kill: flash karma delta (no counter)
}

export class BattleCrabsEngine {
  private readonly env: WorldEnvironment;
  private readonly island: IslandVisuals;
  private readonly particles: ParticleSystem;
  private readonly network: NetworkClient;
  public readonly sound: SoundManager;
  private readonly voice: VoiceChat;
  private voiceSpeakingIds: string[] = [];
  private readonly callbacks: EngineCallbacks;

  private readonly crabs: Map<string, CrabVisual> = new Map();
  private readonly animals: Map<string, WildlifeVisual> = new Map();
  private readonly predatorSeagulls: Map<string, PredatorSeagullVisual> = new Map();
  private readonly parrots: Map<string, ParrotVisual> = new Map();
  private readonly ammoBoxVisuals: Map<
    string,
    { group: THREE.Group; ring: THREE.Mesh; data: AmmoBoxSnapshot }
  > = new Map();
  private readonly cigPackVisuals: Map<
    string,
    { group: THREE.Group; data: CigarettePackSnapshot }
  > = new Map();
  private coconutVisual: {
    id: string;
    group: THREE.Group;
    ring: THREE.Mesh;
    data: ShotgunPickupSnapshot;
  } | null = null;
  private readonly projectileVisuals: Map<string, { group: THREE.Group; kind: 'smoke' | 'coconut' }> = new Map();
  private readonly activeCloudIds: Set<string> = new Set();
  private roster: Map<string, string> = new Map();
  private roundState: RoundState | null = null;
  private lastCountdownSec = -1;
  private tauntBubbles: Map<string, { text: string; until: number }> = new Map();
  private lastParrotFeedAt = 0;
  private krakenVisuals: KrakenVisual[] = [];
  // Volcano event: snapshot state + pooled rock/marker visuals.
  private volcanoState: VolcanoSnapshot = { phase: 'idle', phaseRatio: 0, rocks: [] };
  private readonly volcanoRockVisuals: Map<string, {
    rock: THREE.Group;
    marker: THREE.Group;
    discMat: THREE.MeshBasicMaterial;
    ringMat: THREE.MeshBasicMaterial;
    innerRing: THREE.Mesh;
    targetX: number;
    targetZ: number;
    impactInMs: number;
    flightRatio: number;
    lastTrailAt: number;
    lastWhistleAt: number;
  }> = new Map();
  private pendingKraken: KrakenVisual | null = null;
  private shotgunVisual: {
    id: string;
    group: THREE.Group;
    weaponPivot: THREE.Group;
    ring: THREE.Mesh;
    data: ShotgunPickupSnapshot;
  } | null = null;
  private readonly keys: Set<string> = new Set();
  // Mobile MVP touch layer state. touchMode only gates pointer lock,
  // quality tier, LOD distance and prompt wording; every gameplay
  // handler below is shared with keyboard/mouse.
  private touchMode = false;
  private touchMoveF = 0;
  private touchMoveR = 0;
  private touchMoveMagnitude = 0;
  private touchFireHeld = false;

  private connected = false;
  private joined = false;
  private pointerLocked = false;
  private pointerLockAvailable = true;
  private pointerLockedAt = 0;
  private isDraggingCamera = false;
  private lastDragX = 0;
  private lastDragY = 0;

  private playerId: string | null = null;
  private playerScale = 1.0;
  private selfState: SelfPlayerState | null = null;
  private leaderboard: LeaderboardEntry[] = [];
  private onlinePlayers = 0;
  private npcCount: number = GAME_CONSTANTS.NPC_TOTAL_COUNT;
  private killedByBanner: string | null = null;
  private killedByName: string | null = null;
  private killedByWeapon: string | null = null;

  // Local player physics state (client-predicted for crisp 60fps feel!)
  private px = 0;
  private py = 2;
  private pz = 0;
  private vy = 0;
  private pRotY = 0;
  private grounded = true;

  // Roll, sprint stamina, crouch-cover & hold-to-bury / hold-to-loot state
  private rollEndTime = 0;
  private rollCooldownEnd = 0;
  private rollDirX = 0;
  private rollDirZ = 1;
  private crouchCover = false;
  private isAiming = false;
  private aimFactor = 0; // smooth 0..1 ADS zoom blend
  private stamina: number = GAME_CONSTANTS.STAMINA_MAX;
  private staminaExhausted = false;
  private isSprinting = false;
  private shiftDownAt = 0;
  private nearbyFood: 'seaweed' | 'starfish' | null = null;
  private holdingBuryKey = false;
  private holdingLootKey = false;
  private holdingSmokeKey = false;
  private holdingSupplyKey = false;
  private mouseFireHeld = false;
  private supplyDropState: SupplyDropSnapshot | null = null;
  private supplyVisual: { group: THREE.Group; ring: THREE.Mesh; beam: THREE.Mesh; lid: THREE.Group; chute: THREE.Group } | null = null;
  private lastSupplyFlareAt = 0;
  // Coconut hold-to-aim: [H] lights the fuse (3s cook, no cancel).
  // MOUSE moves a ground target (forward = farther, sideways =
  // sideways) independent of the camera; release throws to it.
  private coconutAiming = false;
  private coconutAimStartedAt = 0;
  private coconutTargetX = 0;
  private coconutTargetZ = 0;
  private nextCookTickAt = 0;
  private readonly trajectoryGroup = new THREE.Group();
  private readonly trajectoryDots: THREE.Mesh[] = [];
  private readonly trajectoryDotMat = new THREE.MeshBasicMaterial({ color: 0x7dff5a });
  private readonly landingRingMat = new THREE.MeshBasicMaterial({
    color: 0x7dff5a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false,
  });
  private landingRing: THREE.Mesh | null = null;

  // Shooting recoil, knockback, FOV punch, and camera shake
  private recoilPitch = 0;
  private recoilYaw = 0;
  private recoilFov = 0;
  private camShake = 0;
  // Coconut-blast concussion: peak intensity + start, enveloped over 5s.
  private concussionStartedAt = 0;
  private concussionPeak = 0;
  private concussionMuffleApplied = 0;
  private readonly reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private hitstopUntil = 0; // client timescale dip on your kill
  private sprintFovBlend = 0;
  private footstepAcc = 0;
  private lastGoldenSparkleAt = 0;
  private knockVx = 0;
  private knockVz = 0;
  private lastLocalShotSent = 0;

  // Camera orbit angles
  private camYaw = 0.6;
  private camPitch = 0.36;
  // Death cam blend 0..1: while dead the view smoothly tilts up to the
  // sky from ground level (corpse gaze) and stays there until respawn.
  private deathCamT = 0;
  private orbitAngle = 0.4;

  // Timers
  private lastFrameTime = performance.now();
  private lastNetSend = 0;
  private lastSandScoopSfx = 0;
  private lastParticleTick = 0;
  private lastHeartbeatAt = 0;
  private prevAlive = false;
  // Cinematic join (initial join only): swoop -> title -> parachute drop.
  private cinematicStartedAt = 0;
  private cinematicDurationMs = 0;
  private cinematicGroundY = 0;
  private cinematicSpawnX = 0;
  private cinematicSpawnZ = 0;
  private cinematicTitlePlayed = false;
  private cinematicFlutterPlayed = false;
  private prevBurrowed = false;
  // Meme egg pack (client side; server validates everything).
  private konamiProgress = 0;
  private rPressTimes: number[] = [];
  private corpseSpots: Array<{ x: number; z: number; until: number }> = [];
  private memeState: MemeSnapshot = { raveEndsInMs: 0, toiletAvailable: true };
  private lastRaveFxAt = 0;
  private raveFxColorIdx = 0;
  private prevReloading = false;
  private rafId = 0;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, options?: { touchMode?: boolean }) {
    this.callbacks = callbacks;
    this.touchMode = !!options?.touchMode;
    this.sound = new SoundManager();
    this.env = createWorldEnvironment(container, { lowQuality: this.touchMode });
    this.island = createIslandVisuals();
    this.env.scene.add(this.island.group);
    this.particles = new ParticleSystem(this.env.scene, this.touchMode ? 0.5 : 1);
    // Coconut trajectory preview: pooled dots + landing ring, hidden
    // unless holding [H]. Dots/ring turn green -> amber -> red as the
    // 3s cook fuse burns down.
    {
      const dotGeo = new THREE.SphereGeometry(0.11, 8, 6);
      for (let i = 0; i < 72; i++) {
        const dot = new THREE.Mesh(dotGeo, this.trajectoryDotMat);
        dot.visible = false;
        this.trajectoryDots.push(dot);
        this.trajectoryGroup.add(dot);
      }
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.82, 28), this.landingRingMat);
      ring.rotation.x = -Math.PI / 2;
      this.landingRing = ring;
      this.trajectoryGroup.add(ring);
      const center = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), this.trajectoryDotMat);
      center.name = 'landing-center';
      this.trajectoryGroup.add(center);
      this.trajectoryGroup.visible = false;
      this.env.scene.add(this.trajectoryGroup);
    }

    this.network = new NetworkClient({
      onStatus: (connected) => {
        this.connected = connected;
        this.emitHud();
      },
      onMessage: (msg) => this.handleServerMessage(msg),
    });
    this.voice = new VoiceChat({
      send: (msg) => this.network.send(msg),
      onState: () => this.emitHud(),
      onError: (message) => this.callbacks.onFeedEvent(message, 'info'),
    });

    this.bindInputs();
    this.loop(performance.now());
  }

  public joinGame(nickname: string, shellIdx = 0, hatIdx = 0, crabClass: CrabClassId = 'assassin'): void {
    this.sound.unlock();
    this.voice.unlockAudio(); // join click is the autoplay gesture
    const mutator = new URLSearchParams(window.location.search).get('mutator') ?? undefined;
    this.network.send({ type: 'join', name: nickname, shellIdx, hatIdx, mutator, crabClass });
  }

  /** Intermission class change (server validates phase). */
  public setClass(crabClass: CrabClassId): void {
    this.network.send({ type: 'set_class', crabClass });
  }

  /** Scout scoped (sniper out, not shotgun override). */
  public get isScoping(): boolean {
    return (
      this.isAiming &&
      this.selfState?.crabClass === 'scout' &&
      (this.selfState?.shotgunAmmo ?? 0) === 0
    );
  }

  public get isTouchMode(): boolean {
    return this.touchMode;
  }

  /**
   * Hybrid laptops: reveal touch UI after the first real touch.
   * Quality tier is applied at construction when touch is detected
   * up front; a late switch still drops pixel ratio/shadow size.
   */
  public setTouchMode(on: boolean): void {
    if (this.touchMode === on) return;
    this.touchMode = on;
    if (on) {
      this.keys.clear();
      this.isAiming = false;
      this.isDraggingCamera = false;
      if (document.pointerLockElement) document.exitPointerLock();
      this.env.setLowQuality();
      this.particles.setCapScale(0.5);
    } else {
      this.setTouchMove(0, 0, 0);
      this.touchFireHeld = false;
    }
    this.emitHud();
  }

  public resize(): void {
    this.env.resize();
  }

  /** Tap-to-skip for the cinematic join (same 300ms grace as keys). */
  public skipCinematic(): void {
    if (this.cinematicActive && performance.now() - this.cinematicStartedAt > 300) {
      this.finishCinematic(true);
    }
  }

  /** Push-to-talk held/released (hold [Z] on PC, mic button on touch/HUD). */
  public setVoicePtt(held: boolean): void {
    this.voice.setPtt(held);
  }

  /** Explicit mic enable (menu/HUD button); never auto-requested. */
  public enableVoiceMic(): Promise<boolean> {
    return this.voice.enableMic();
  }

  public toggleVoiceHearMuted(): boolean {
    return this.voice.toggleHearMuted();
  }

  public get voiceState(): VoiceUiState {
    return this.voice.state;
  }

  /** Analog stick intent from the touch layer (unit dir + magnitude). */
  public setTouchMove(f: number, r: number, magnitude: number): void {
    this.touchMoveF = f;
    this.touchMoveR = r;
    this.touchMoveMagnitude = Math.max(0, Math.min(1, magnitude));
  }

  /**
   * Shared look math for mouse and touch drag. While cooking a
   * coconut the delta drives the ground TARGET (camera stays put),
   * exactly as mouse movement does; otherwise it orbits the camera
   * with ADS-tightened sensitivity. `scale` lets touch drags cover
   * more angle per pixel than a mouse.
   */
  public applyLookDelta(dx: number, dy: number, scale = 1): void {
    if (!this.joined) return;
    if (this.coconutAiming) {
      const sens = GAME_CONSTANTS.COCONUT_TARGET_MOUSE_SENSITIVITY;
      const fwdX = -Math.sin(this.camYaw);
      const fwdZ = -Math.cos(this.camYaw);
      const rightX = Math.cos(this.camYaw);
      const rightZ = -Math.sin(this.camYaw);
      this.coconutTargetX += (rightX * dx - fwdX * dy) * sens;
      this.coconutTargetZ += (rightZ * dx - fwdZ * dy) * sens;
      const clamped = clampCoconutTarget(this.px, this.pz, this.coconutTargetX, this.coconutTargetZ);
      this.coconutTargetX = clamped.x;
      this.coconutTargetZ = clamped.z;
      return;
    }
    const scopeTighten = this.isScoping ? 0.85 : 0.46;
    const sensitivity = 0.0032 * (1 - this.aimFactor * scopeTighten) * scale;
    this.camYaw -= dx * sensitivity;
    // Full sky-to-ground vertical look (-1.22 rad = high into the sky, +1.22 rad = down at the sand)
    this.camPitch = clamp(this.camPitch + dy * sensitivity, -1.22, 1.22);
  }

  /**
   * Discrete touch actions dispatch to the exact handlers the
   * keyboard/mouse use, with identical press/hold/cancel semantics.
   */
  public pressAction(action: TouchAction, phase: 'down' | 'up'): void {
    if (!this.joined) return;
    this.sound.unlock();
    if (action === 'voice' && phase === 'up') {
      this.voice.setPtt(false); // release always lands, even mid-cinematic
      return;
    }
    if (this.cinematicActive) {
      if (phase === 'down') this.skipCinematic();
      return;
    }
    if (action === 'voice') {
      this.voice.setPtt(true);
      return;
    }
    if (phase === 'up') {
      if (action === 'fire') this.touchFireHeld = false;
      else if (action === 'interact') this.cancelInteractHold();
      else if (action === 'coconut' && this.coconutAiming) this.releaseCoconutAim();
      return;
    }
    if (!this.selfState?.alive) return;
    switch (action) {
      case 'fire':
        if (!this.coconutAiming) {
          this.touchFireHeld = true;
          this.performPrimaryAttack();
        }
        break;
      case 'ads':
        if (this.isAiming) {
          this.isAiming = false;
          this.emitHud();
        } else if (!this.isActionLocked()) {
          const hasFirearm =
            this.selfState.shotgunAmmo > 0 ||
            this.selfState.ammo > 0 ||
            this.selfState.clips > 0;
          if (hasFirearm) {
            this.isAiming = true;
            this.emitHud();
          }
        }
        break;
      case 'roll':
        this.crouchCover = false;
        this.tryRoll();
        break;
      case 'jump':
        this.crouchCover = false;
        this.tryJump();
        break;
      case 'interact':
        if (!this.coconutAiming) this.handleInteractPress();
        break;
      case 'burrow':
        this.tryBurrow();
        break;
      case 'reload':
        this.pressReload();
        break;
      case 'coconut':
        this.startCoconutAim();
        break;
    }
  }

  /** Mode-aware prompt wording: touch never shows keyboard hints. */
  private hint(pc: string, touch: string): string {
    return this.touchMode ? touch : pc;
  }

  public requestPointerLock(): void {
    if (this.touchMode) return; // touch mode never captures the pointer
    if (!this.joined) return;
    this.sound.unlock();
    const el = this.env.renderer.domElement;
    if (document.pointerLockElement !== el && el.requestPointerLock) {
      try {
        const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            this.pointerLockAvailable = false;
          });
        }
      } catch {
        this.pointerLockAvailable = false;
      }
    }
  }

  private bindInputs(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);

    const canvas = this.env.renderer.domElement;
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onWindowBlur = (): void => {
    // No cancel for a lit coconut: losing focus throws it where aimed
    // rather than letting it explode in hand while tabbed away.
    if (this.coconutAiming) this.releaseCoconutAim();
    this.voice.setPtt(false);
    this.keys.clear();
    this.setTouchMove(0, 0, 0);
    this.touchFireHeld = false;
    this.isAiming = false;
    this.isDraggingCamera = false;
    if (this.holdingBuryKey) {
      this.holdingBuryKey = false;
      this.network.send({ type: 'bury_cancel' });
    }
    if (this.holdingLootKey) {
      this.holdingLootKey = false;
      this.network.send({ type: 'loot_cancel' });
    }
    if (this.holdingSmokeKey) {
      this.holdingSmokeKey = false;
      this.network.send({ type: 'smoke_cancel' });
    }
    if (this.holdingSupplyKey) {
      this.holdingSupplyKey = false;
      this.network.send({ type: 'supply_cancel' });
    }
    this.mouseFireHeld = false;
  };

  private onResize = (): void => {
    this.env.resize();
  };

  private onPointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.env.renderer.domElement;
    if (this.pointerLocked && !wasLocked) {
      this.pointerLockedAt = performance.now();
      this.pointerLockAvailable = true;
    }
    this.emitHud();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.joined) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    if (this.cinematicActive) {
      // Any key skips (small grace so the join keystroke cannot).
      if (performance.now() - this.cinematicStartedAt > 300) this.finishCinematic(true);
      return;
    }

    this.sound.unlock();
    this.keys.add(e.code);

    // Meme egg: Konami code ↑↑↓↓←→←→ B A. Arrows still move the crab;
    // the B is swallowed (it would burrow) only when it is the
    // expected next step of the sequence.
    if (!e.repeat && this.selfState?.alive) {
      const KONAMI = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','KeyB','KeyA'];
      if (e.code === KONAMI[this.konamiProgress]) {
        const expectedB = e.code === 'KeyB';
        this.konamiProgress += 1;
        if (this.konamiProgress >= KONAMI.length) {
          this.konamiProgress = 0;
          this.network.send({ type: 'konami' });
        }
        if (expectedB) return; // do not burrow mid-code
      } else {
        this.konamiProgress = e.code === KONAMI[0] ? 1 : 0;
      }
    }

    // Shortcut to toggle keybindings overlay (K or ? / Slash)
    if (!e.repeat && (e.code === 'KeyK' || e.code === 'Slash')) {
      e.preventDefault();
      this.callbacks.onToggleHelp();
      return;
    }

    // Push-to-talk: hold [Z]. ([V] is already dodge-roll.) Works
    // while cooking/channeling; the voice layer itself refuses to
    // transmit while dead or cinematic.
    if (e.code === 'KeyZ') {
      e.preventDefault();
      if (!e.repeat) this.voice.setPtt(true);
      return;
    }

    if (!this.selfState?.alive) return;

    // While cooking a coconut only movement + camera + [H] release work;
    // every other action is blocked (the fuse does not wait).
    if (this.coconutAiming) {
      if (e.code === 'Space') e.preventDefault();
      return;
    }

    // [E] Context Action: Grab Shotgun (instant) OR Hold [E] (3s) to Hide Gun OR Hold [E] (3s) to Loot Ammo Box!
    if (e.code === 'KeyE') {
      if (!e.repeat) {
        this.handleInteractPress();
      }
      return;
    }

    // Reload pistol by hitting [R]. Meme egg: three quick [R] presses
    // near the shipwreck attempt the Crab Rave (server validates).
    if (!e.repeat && e.code === 'KeyR') {
      this.pressReload();
      return;
    }

    // Player-only Underground Sand Burrow (Q or B) to hide from diving seagulls!
    if (!e.repeat && (e.code === 'KeyQ' || e.code === 'KeyB')) {
      this.tryBurrow();
      return;
    }

    // Ignore movement/action shortcuts while actively holding E to bury/loot or burrowed underground
    if (this.isActionLocked()) return;

    if (e.code === 'Space') {
      e.preventDefault();
      this.crouchCover = false;
      this.tryJump();
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      e.preventDefault();
      if (!e.repeat) {
        this.shiftDownAt = performance.now();
      }
      this.crouchCover = false;
    } else if (!e.repeat && e.code === 'KeyV') {
      e.preventDefault();
      this.crouchCover = false;
      this.tryRoll();
    } else if (!e.repeat && e.code === 'KeyC') {
      e.preventDefault();
      this.crouchCover = !this.crouchCover;
      this.emitHud();
    } else if (e.code === 'KeyF') {
      // Meme egg: [F] by a fresh corpse pays respects instead of
      // knifing. Everywhere else [F] is still the knife.
      if (!e.repeat && this.nearCorpseSpot()) {
        this.network.send({ type: 'respects' });
      } else {
        this.performKnifeAttack();
      }
    } else if (e.code === 'KeyT') {
      this.network.send({ type: 'emote', emote: 'talk' });
    } else if (!e.repeat && e.code === 'KeyG') {
      this.tryThrow('smoke');
    } else if (!e.repeat && e.code === 'KeyH') {
      this.startCoconutAim();
    } else if (!e.repeat && e.code === 'KeyX') {
      this.network.send({ type: 'emote', emote: 'dig' });
    } else if (!e.repeat && ['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
      this.network.send({ type: 'taunt', tauntIdx: Number(e.code.slice(-1)) - 1 });
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'KeyZ') {
      this.voice.setPtt(false);
      return;
    }
    if (e.code === 'KeyH' && this.coconutAiming) {
      this.releaseCoconutAim();
      return;
    }
    // Quick-tap Shift (<180ms) performs a Dodge-Roll; holding Shift sprints!
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && this.shiftDownAt > 0) {
      const heldMs = performance.now() - this.shiftDownAt;
      this.shiftDownAt = 0;
      if (heldMs < 185 && this.selfState?.alive && !this.isActionLocked()) {
        this.tryRoll();
      }
    }
    if (e.code === 'KeyE') {
      this.cancelInteractHold();
    }
  };

  /** Hold-E channels immobilize; cooking a coconut only slows movement. */
  private isChannelLocked(): boolean {
    return (
      this.holdingBuryKey ||
      this.holdingLootKey ||
      this.holdingSmokeKey ||
      this.holdingSupplyKey ||
      (this.selfState !== null &&
        (this.selfState.buryProgress > 0 ||
          this.selfState.lootProgress > 0 ||
          this.selfState.smokeProgress > 0 ||
          this.selfState.supplyProgress > 0 ||
          this.selfState.burrowRemainingMs > 0))
    );
  }

  private isActionLocked(): boolean {
    return this.isChannelLocked() || this.coconutAiming || this.cinematicStartedAt > 0;
  }

  private get cinematicActive(): boolean {
    return this.cinematicStartedAt > 0;
  }

  private cinematicT(now: number): number {
    if (!this.cinematicActive) return 1;
    return Math.max(0, Math.min(1, (now - this.cinematicStartedAt) / this.cinematicDurationMs));
  }

  /** Landing (natural or skipped): hand control over, end protection. */
  private finishCinematic(skipped: boolean): void {
    if (!this.cinematicActive) return;
    this.cinematicStartedAt = 0;
    this.py = this.cinematicGroundY;
    this.px = this.cinematicSpawnX;
    this.pz = this.cinematicSpawnZ;
    this.vy = 0;
    this.grounded = true;
    // Face the island centre for the first gameplay frame.
    this.camYaw = Math.atan2(this.px, this.pz);
    this.camPitch = 0.36;
    this.pRotY = Math.atan2(-this.px, -this.pz);
    const myCrab = this.playerId ? this.crabs.get(this.playerId) : null;
    if (myCrab) {
      myCrab.root.position.set(this.px, this.py, this.pz);
      myCrab.state = 'idle';
      myCrab.parachuting = false;
      myCrab.triggerLandSquash(skipped ? 0.45 : 0.9);
    }
    this.particles.spawnSandPuff(this.px, this.py, this.pz, skipped ? 5 : 12, 1.15);
    this.sound.playLandingThump();
    this.network.send({ type: 'cinematic_done' });
    this.network.send({
      type: 'input',
      x: Math.round(this.px * 100) / 100,
      y: Math.round(this.py * 100) / 100,
      z: Math.round(this.pz * 100) / 100,
      rotY: Math.round(this.pRotY * 100) / 100,
      state: 'idle',
    });
    this.callbacks.onFeedEvent(
      this.hint('You blended into the beach! Shoot with Left Click, Hide Gun with [E] (3s).', 'You blended into the beach! FIRE to shoot, hold HIDE GUN (3s) to bury it.'),
      'info'
    );
    this.emitHud();
  }

  /** Easter-egg cigarette buff active (server-timed). */
  private get smokeBuffed(): boolean {
    return !!this.selfState?.alive && (this.selfState?.smokeBuffRemainingMs ?? 0) > 0;
  }

  /** [R] / touch RELOAD: reload + triple-press Crab Rave attempt. */
  private pressReload(): void {
    const nowMs = performance.now();
    this.rPressTimes = this.rPressTimes.filter(
      (t) => nowMs - t < GAME_CONSTANTS.RAVE_PRESS_WINDOW_MS
    );
    this.rPressTimes.push(nowMs);
    if (this.rPressTimes.length >= 3) {
      this.rPressTimes = [];
      this.network.send({ type: 'rave_attempt' });
    }
    this.tryReload();
  }

  /** [E] released / INTERACT button released: cancel hold channels. */
  private cancelInteractHold(): void {
    if (this.holdingBuryKey) {
      this.holdingBuryKey = false;
      if (this.selfState && this.selfState.buryProgress > 0) {
        this.network.send({ type: 'bury_cancel' });
      }
    }
    if (this.holdingLootKey) {
      this.holdingLootKey = false;
      if (this.selfState && this.selfState.lootProgress > 0) {
        this.network.send({ type: 'loot_cancel' });
      }
    }
    if (this.holdingSmokeKey) {
      this.holdingSmokeKey = false;
      if (this.selfState && this.selfState.smokeProgress > 0) {
        this.network.send({ type: 'smoke_cancel' });
      }
    }
    if (this.holdingSupplyKey) {
      this.holdingSupplyKey = false;
      if (this.selfState && this.selfState.supplyProgress > 0) {
        this.network.send({ type: 'supply_cancel' });
      }
    }
  }

  private tryReload(): void {
    if (!this.selfState || !this.selfState.alive || this.isActionLocked()) return;
    if (this.selfState.reloadProgress > 0) return;
    if (this.selfState.ammo >= this.selfState.maxAmmo) return;
    if (this.selfState.clips <= 0) {
      this.sound.playDryClick();
      this.callbacks.onFeedEvent(this.hint('No clips left! Find a treasure box [Hold E].', 'No clips left! Find a treasure box and hold LOOT.'), 'info');
      return;
    }
    this.sound.playReloadClick(false);
    this.network.send({ type: 'reload' });
  }

  private tryBurrow(): void {
    if (!this.selfState || !this.selfState.alive) return;
    if (this.isActionLocked()) return;
    if (this.selfState.burrowCooldownMs > 0) {
      this.callbacks.onFeedEvent(
        `Sand burrow recharging (${(this.selfState.burrowCooldownMs / 1000).toFixed(1)}s)`,
        'info'
      );
      return;
    }
    if (getTerrainHeight(this.px, this.pz) < -0.15) {
      this.callbacks.onFeedEvent('Get onto sand to burrow underground!', 'info');
      return;
    }
    this.crouchCover = false;
    this.network.send({ type: 'burrow' });
    this.sound.playSandScoop();
    this.particles.spawnSandPuff(this.px, this.py, this.pz, 9, 1.25);
  }

  private findNearestAmmoBox(): AmmoBoxSnapshot | null {
    let best: AmmoBoxSnapshot | null = null;
    let bestDist: number = GAME_CONSTANTS.AMMO_BOX_INTERACT_RANGE;
    for (const entry of this.ammoBoxVisuals.values()) {
      const d = Math.hypot(entry.data.x - this.px, entry.data.z - this.pz);
      if (d <= bestDist) {
        bestDist = d;
        best = entry.data;
      }
    }
    return best;
  }

  private findNearestCigPack(): CigarettePackSnapshot | null {
    let best: CigarettePackSnapshot | null = null;
    let bestDist: number = GAME_CONSTANTS.SMOKE_INTERACT_RANGE;
    for (const entry of this.cigPackVisuals.values()) {
      if (!entry.data.available) continue;
      const d = Math.hypot(entry.data.x - this.px, entry.data.z - this.pz);
      if (d <= bestDist) {
        bestDist = d;
        best = entry.data;
      }
    }
    return best;
  }

  private isNearShotgun(): boolean {
    if (!this.shotgunVisual) return false;
    return (
      Math.hypot(this.shotgunVisual.data.x - this.px, this.shotgunVisual.data.z - this.pz) <=
      GAME_CONSTANTS.SHOTGUN_PICKUP_RANGE
    );
  }

  private isNearCoconut(): boolean {
    if (!this.coconutVisual) return false;
    return (
      Math.hypot(this.coconutVisual.data.x - this.px, this.coconutVisual.data.z - this.pz) <=
      GAME_CONSTANTS.COCONUT_PICKUP_RANGE
    );
  }

  private isNearSupplyDrop(): boolean {
    const d = this.supplyDropState;
    if (!d || d.state !== 'landed') return false;
    return Math.hypot(d.x - this.px, d.z - this.pz) <= GAME_CONSTANTS.SUPPLY_INTERACT_RANGE;
  }

  private tryThrow(kind: 'smoke' | 'coconut'): void {
    if (kind === 'coconut') {
      this.startCoconutAim();
      return;
    }
    if (!this.selfState?.alive || this.isActionLocked()) return;
    if (this.selfState.smokeBombs <= 0) {
      this.callbacks.onFeedEvent(this.hint('No smoke bombs! Loot a treasure box [Hold E].', 'No smoke bombs! Loot a treasure box.'), 'info');
      return;
    }
    const dir = this.cameraAimDirection();
    this.pRotY = Math.atan2(dir.x, dir.z);
    this.sound.playThrowWhoosh();
    const localCrab = this.playerId ? this.crabs.get(this.playerId) : null;
    localCrab?.triggerSlash();
    this.network.send({ type: 'throw', kind, dirX: dir.x, dirY: dir.y, dirZ: dir.z });
  }

  private cameraAimDirection(): THREE.Vector3 {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), this.env.camera);
    return raycaster.ray.direction.clone();
  }

  /**
   * [H] pressed: light the coconut and aim. The mouse moves a ground
   * target (camera stays), the dotted arc + ring show the exact landing
   * spot (shared ballistic solver with the server). The bomb cooks
   * for 3s from now: release [H] to throw, or it explodes in hand.
   * No cancel. Movement slows to 45%; no sprint/roll/jump/shoot/bury.
   */
  private startCoconutAim(): void {
    if (!this.selfState?.alive || this.coconutAiming) return;
    if (this.isChannelLocked() || this.selfState.reloadProgress > 0) return;
    if (performance.now() < this.rollEndTime) return;
    if (this.selfState.coconuts <= 0) {
      this.callbacks.onFeedEvent('No coconut bomb! Find the glowing coconut pickup.', 'info');
      return;
    }
    this.coconutAiming = true;
    this.coconutAimStartedAt = performance.now();
    this.nextCookTickAt = 0;
    // Target starts ahead of the crab (camera facing), mouse takes over.
    this.coconutTargetX = this.px - Math.sin(this.camYaw) * GAME_CONSTANTS.COCONUT_TARGET_DEFAULT_RANGE;
    this.coconutTargetZ = this.pz - Math.cos(this.camYaw) * GAME_CONSTANTS.COCONUT_TARGET_DEFAULT_RANGE;
    this.isAiming = false; // ADS off; the trajectory is the aim now
    this.crouchCover = false;
    this.network.send({ type: 'coconut_aim_start' });
    this.updateCoconutTrajectory(performance.now());
    this.emitHud();
  }

  /** [H] released: throw to the mouse-aimed ground target. */
  private releaseCoconutAim(): void {
    if (!this.coconutAiming) return;
    this.coconutAiming = false;
    this.trajectoryGroup.visible = false;
    const clamped = clampCoconutTarget(this.px, this.pz, this.coconutTargetX, this.coconutTargetZ);
    this.pRotY = Math.atan2(clamped.x - this.px, clamped.z - this.pz);
    this.sound.playThrowWhoosh();
    const localCrab = this.playerId ? this.crabs.get(this.playerId) : null;
    localCrab?.triggerSlash();
    this.network.send({ type: 'coconut_release', targetX: clamped.x, targetZ: clamped.z });
    this.emitHud();
  }

  /** Local aim ended without a throw (death / server rejected / fizzle). */
  private cancelCoconutAimLocal(): void {
    if (!this.coconutAiming) return;
    this.coconutAiming = false;
    this.trajectoryGroup.visible = false;
    this.emitHud();
  }

  private coconutCookRemainingMs(now: number): number {
    if (!this.coconutAiming) return 0;
    return Math.max(0, GAME_CONSTANTS.COCONUT_COOK_MS - (now - this.coconutAimStartedAt));
  }

  /** Dotted arc + landing ring, green -> red as the cook fuse burns. */
  private updateCoconutTrajectory(now: number): void {
    if (!this.coconutAiming) {
      this.trajectoryGroup.visible = false;
      return;
    }
    // Target is a world spot; keep it inside the allowed ring as the
    // crab shuffles at 45% speed, and face the crab toward it.
    const clamped = clampCoconutTarget(this.px, this.pz, this.coconutTargetX, this.coconutTargetZ);
    this.coconutTargetX = clamped.x;
    this.coconutTargetZ = clamped.z;
    this.pRotY = Math.atan2(clamped.x - this.px, clamped.z - this.pz);
    const traj = solveTargetedThrow(
      this.px, this.py, this.pz, this.playerScale,
      clamped.x, clamped.z,
      getTerrainHeight
    );
    if (!traj) {
      this.trajectoryGroup.visible = false;
      return;
    }
    this.trajectoryGroup.visible = true;
    const ratio = 1 - this.coconutCookRemainingMs(now) / GAME_CONSTANTS.COCONUT_COOK_MS;
    const hue = 0.33 * (1 - Math.min(1, ratio));
    this.trajectoryDotMat.color.setHSL(hue, 0.95, 0.55);
    this.landingRingMat.color.setHSL(hue, 0.95, 0.55);
    const pts = traj.points;
    const stride = Math.max(1, Math.ceil(pts.length / this.trajectoryDots.length));
    let shown = 0;
    for (let i = 0; i < pts.length && shown < this.trajectoryDots.length; i += stride) {
      const dot = this.trajectoryDots[shown++];
      dot.position.set(pts[i].x, pts[i].y, pts[i].z);
      dot.visible = true;
    }
    for (; shown < this.trajectoryDots.length; shown++) {
      this.trajectoryDots[shown].visible = false;
    }
    if (this.landingRing) {
      this.landingRing.position.set(
        traj.landing.x,
        getTerrainHeight(traj.landing.x, traj.landing.z) + 0.09,
        traj.landing.z
      );
      const pulse = 1.55 + Math.sin(now / 90) * 0.14 + ratio * 0.35;
      this.landingRing.scale.setScalar(pulse);
    }
    const center = this.trajectoryGroup.getObjectByName('landing-center');
    if (center) center.position.set(traj.landing.x, traj.landing.y, traj.landing.z);
    // Accelerating fuse ticks.
    if (now >= this.nextCookTickAt) {
      this.sound.playCookTick(Math.min(1, ratio));
      this.nextCookTickAt = now + (430 - Math.min(1, ratio) * 310);
    }
  }

  private nearCorpseSpot(): boolean {
    const nowMs = performance.now();
    this.corpseSpots = this.corpseSpots.filter((c) => nowMs < c.until);
    return this.corpseSpots.some(
      (c) => Math.hypot(this.px - c.x, this.pz - c.z) <= GAME_CONSTANTS.RESPECTS_RANGE
    );
  }

  private nearGoldenToilet(): boolean {
    if (!this.memeState.toiletAvailable) return false;
    const toilet = getWorldLayout().goldenToilet;
    return Math.hypot(this.px - toilet.x, this.pz - toilet.z) <= GAME_CONSTANTS.TOILET_RANGE;
  }

  private handleInteractPress(): void {
    if (!this.selfState || !this.selfState.alive || this.coconutAiming) return;

    // 1. Grab special island Shotgun if standing right beside it!
    if (this.isNearShotgun()) {
      this.network.send({ type: 'pickup_shotgun' });
      return;
    }

    // 1b. Grab the coconut bomb pickup.
    if (this.isNearCoconut()) {
      if ((this.selfState.coconuts ?? 0) >= 1) {
        this.callbacks.onFeedEvent(this.hint('Already carrying a coconut bomb [H] to throw.', 'Already carrying a coconut bomb — hold 🥥 to throw.'), 'info');
      } else {
        this.network.send({ type: 'pickup_coconut' });
      }
      return;
    }

    // 1c. Meme egg: the golden toilet by the wreck. [E] to sit.
    // Below weapon pickups, above everything else.
    if (this.nearGoldenToilet()) {
      this.network.send({ type: 'toilet_sit' });
      return;
    }

    // 1d. Supply crate landed nearby: Hold E 6s to unpack (full HP,
    // full armor, full ammo). Beats bury/loot; damage interrupts.
    if (this.isNearSupplyDrop()) {
      this.holdingSupplyKey = true;
      this.network.send({ type: 'supply_start' });
      return;
    }

    // 2. Easter egg: near a shipwreck cigarette pack, Hold E for 3s to smoke.
    const nearPack = this.findNearestCigPack();
    if (nearPack) {
      this.holdingSmokeKey = true;
      this.network.send({ type: 'smoke_start', packId: nearPack.id });
      return;
    }

    // 3. If near a small ammo treasure box, Hold E for 3s to loot (+2 clips)
    const nearBox = this.findNearestAmmoBox();
    if (nearBox) {
      this.holdingLootKey = true;
      this.network.send({ type: 'loot_start', boxId: nearBox.id });
      return;
    }

    // 4. If carrying an exposed firearm (pistol or shotgun), Hold E for 3s to bury & hide it!
    if (this.selfState.weapon !== 'hidden' && this.selfState.weapon !== 'knife') {
      this.holdingBuryKey = true;
      this.network.send({ type: 'bury_start' });
      return;
    }

    this.callbacks.onFeedEvent('Your weapon is already hidden.', 'info');
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (this.touchMode) return; // synthesized tap: never pointer-lock/fire
    if (!this.joined) return;
    this.sound.unlock();
    if (this.cinematicActive) {
      if (performance.now() - this.cinematicStartedAt > 300) this.finishCinematic(true);
      return;
    }

    if (e.button === 0) {
      // First click while unlocked ONLY captures mouse view — never accidentally fires the weapon!
      if (!this.pointerLocked) {
        if (this.pointerLockAvailable) {
          this.requestPointerLock();
          return;
        }
      }
      // Brief grace window right after locking so the capture click never fires
      if (performance.now() - this.pointerLockedAt < 120) {
        return;
      }
      if (this.selfState?.alive && !this.coconutAiming) {
        this.mouseFireHeld = true; // M16 full-auto (others rate-limited)
        this.performPrimaryAttack();
      }
    } else if (e.button === 2) {
      if (this.pointerLocked) {
        // Hold Right Mouse to Zoom / Aim Down Sights (ADS) with pistol or shotgun!
        if (this.selfState?.alive && !this.isActionLocked()) {
          const hasFirearm =
            this.selfState.shotgunAmmo > 0 ||
            this.selfState.ammo > 0 ||
            this.selfState.clips > 0;
          if (hasFirearm) {
            this.isAiming = true;
            this.emitHud();
          }
        }
      } else {
        // Right-drag fallback camera orbit when not pointer-locked
        this.isDraggingCamera = true;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      }
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseFireHeld = false;
    if (e.button === 2) {
      this.isDraggingCamera = false;
      if (this.isAiming) {
        this.isAiming = false;
        this.emitHud();
      }
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.joined || this.touchMode) return;
    // Coconut aiming: mouse drives the ground TARGET, camera stays put.
    // Mouse forward (up) pushes the target farther, sideways slides it.
    // applyLookDelta owns that branch (shared with touch slide-aim).
    if (this.coconutAiming) {
      let dx = e.movementX;
      let dy = e.movementY;
      if (!this.pointerLocked && this.isDraggingCamera) {
        dx = e.clientX - this.lastDragX;
        dy = e.clientY - this.lastDragY;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      }
      this.applyLookDelta(dx, dy, 1);
      return;
    }
    if (this.pointerLocked) {
      this.applyLookDelta(e.movementX, e.movementY, 1);
    } else if (this.isDraggingCamera) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      // 0.0032 * 1.875 = 0.006, the original right-drag sensitivity.
      this.applyLookDelta(dx, dy, 1.875);
    }
  };

  /** Current concussion strength 0..1 (peak x 5s decay envelope). */
  private currentConcussion(now: number): number {
    if (this.concussionPeak <= 0) return 0;
    const v = this.concussionPeak * concussionEnvelope(now - this.concussionStartedAt);
    return v < 0.005 ? 0 : v;
  }

  private clearConcussion(): void {
    this.concussionPeak = 0;
    this.concussionStartedAt = 0;
    if (this.concussionMuffleApplied > 0) {
      this.concussionMuffleApplied = 0;
      this.sound.setConcussionMuffle(0);
    }
  }

  private tryJump(): void {
    if (!this.grounded || this.isActionLocked()) return;
    this.vy = GAME_CONSTANTS.JUMP_VELOCITY;
    this.grounded = false;
    this.sound.playJump();
    this.particles.spawnSandPuff(this.px, this.py, this.pz, 4, 0.8);
  }

  private tryRoll(): void {
    const now = performance.now();
    if (now < this.rollCooldownEnd || this.isActionLocked()) return;
    if (!this.smokeBuffed && this.stamina < GAME_CONSTANTS.STAMINA_ROLL_COST) return;

    if (!this.smokeBuffed) {
      this.stamina = Math.max(0, this.stamina - GAME_CONSTANTS.STAMINA_ROLL_COST);
      if (this.stamina <= 0) this.staminaExhausted = true;
    }

    const move = this.getInputMoveDirection();
    if (move.len > 0.01) {
      this.rollDirX = move.x;
      this.rollDirZ = move.z;
    } else {
      this.rollDirX = -Math.sin(this.camYaw);
      this.rollDirZ = -Math.cos(this.camYaw);
    }

    this.pRotY = Math.atan2(this.rollDirX, this.rollDirZ);
    this.rollEndTime = now + GAME_CONSTANTS.ROLL_DURATION_MS;
    this.rollCooldownEnd = now + GAME_CONSTANTS.ROLL_COOLDOWN_MS;
    this.sound.playRoll();
    this.particles.spawnSandPuff(this.px, this.py, this.pz, 6, 1.0);
  }

  private performPrimaryAttack(): void {
    if (!this.selfState || !this.selfState.alive || this.isActionLocked()) return;

    const usingShotgun = this.selfState.shotgunAmmo > 0;

    if (!usingShotgun) {
      // Wait for reload to finish before shooting
      if (this.selfState.reloadProgress > 0) return;

      // If chamber is empty (0/2) but player still has spare clips: click empty & remind to hit [R]!
      if (this.selfState.ammo <= 0) {
        if (this.selfState.clips > 0) {
          this.sound.playDryClick();
          this.callbacks.onFeedEvent(this.hint(`Empty! Press [R] to reload (${this.selfState.clips} clips left).`, `Empty! Tap ↻ to reload (${this.selfState.clips} clips left).`), 'info');
        } else {
          // Completely out of bullets AND clips -> slash with small close-range knife!
          this.performKnifeAttack();
        }
        return;
      }
    }

    const now = performance.now();
    const cooldown = usingShotgun
      ? GAME_CONSTANTS.SHOTGUN_COOLDOWN_MS
      : classCooldownMs(this.selfState.crabClass);
    if (now - this.lastLocalShotSent < cooldown - 30) return;
    this.lastLocalShotSent = now;

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), this.env.camera);

    const camOrigin = raycaster.ray.origin;
    const camDir = raycaster.ray.direction;

    const maxAim = this.selfState.crabClass === 'scout' && !usingShotgun ? GAME_CONSTANTS.SNIPER_RANGE : 55;
    let aimDist = maxAim;
    for (let t = 4; t < maxAim; t += 0.8) {
      const rx = camOrigin.x + camDir.x * t;
      const ry = camOrigin.y + camDir.y * t;
      const rz = camOrigin.z + camDir.z * t;
      if (ry <= getTerrainHeight(rx, rz) + 0.35) {
        aimDist = t;
        break;
      }
    }

    let bestCrabDist = aimDist;
    for (const [id, crab] of this.crabs) {
      if (id === this.playerId) continue;
      const center = new THREE.Vector3(
        crab.root.position.x,
        crab.root.position.y + 0.55 * crab.scale,
        crab.root.position.z
      );
      const toCenter = center.clone().sub(camOrigin);
      const proj = toCenter.dot(camDir);
      if (proj > 2 && proj < bestCrabDist) {
        const perpSq = toCenter.lengthSq() - proj * proj;
        const rad = 1.15 * crab.scale;
        if (perpSq < rad * rad) {
          bestCrabDist = proj;
        }
      }
    }

    for (const animal of this.animals.values()) {
      const center = new THREE.Vector3(
        animal.root.position.x,
        animal.root.position.y + 0.25,
        animal.root.position.z
      );
      const toCenter = center.clone().sub(camOrigin);
      const proj = toCenter.dot(camDir);
      if (proj > 2 && proj < bestCrabDist) {
        const perpSq = toCenter.lengthSq() - proj * proj;
        const rad = 0.72;
        if (perpSq < rad * rad) {
          bestCrabDist = proj;
        }
      }
    }

    const aimPoint = camOrigin.clone().addScaledVector(camDir, bestCrabDist);
    const muzzle = new THREE.Vector3(this.px, this.py + 0.65 * this.playerScale, this.pz);
    const dir = aimPoint.sub(muzzle).normalize();
    // Scout hip-fire is wild: the sniper only earns its one-shot
    // through the scope (or ADS). Unscoped shots scatter ~2 degrees.
    if (this.selfState.crabClass === 'scout' && !usingShotgun && !this.isAiming) {
      dir.x += (Math.random() - 0.5) * 0.07;
      dir.y += (Math.random() - 0.5) * 0.07;
      dir.z += (Math.random() - 0.5) * 0.07;
      dir.normalize();
    }

    this.pRotY = Math.atan2(dir.x, dir.z);

    // Extra-massive kick when blasting the close-range blunderbuss Shotgun!
    // Cigarette "focus" steadies the claw: recoil x0.45 while buffed.
    const mult =
      (usingShotgun ? 1.65
        : this.selfState.crabClass === 'scout' ? 2.1
        : this.selfState.crabClass === 'tank' ? 0.32
        : 0.7) *
      (this.smokeBuffed ? GAME_CONSTANTS.SMOKE_FOCUS_RECOIL_MULTIPLIER : 1);
    this.recoilPitch += 0.092 * mult;
    this.recoilYaw += (Math.random() - 0.5) * 0.065 * mult;
    this.recoilFov = 5.2 * mult;
    this.camShake = Math.min(0.6, this.camShake + 0.28 * mult);
    this.knockVx -= dir.x * 4.4 * mult;
    this.knockVz -= dir.z * 4.4 * mult;
    this.callbacks.onRecoilKick();

    const localCrab = this.playerId ? this.crabs.get(this.playerId) : null;
    localCrab?.triggerRecoil();

    this.network.send({
      type: 'shoot',
      originX: muzzle.x,
      originY: muzzle.y,
      originZ: muzzle.z,
      dirX: dir.x,
      dirY: dir.y,
      dirZ: dir.z,
    });
  }

  private performKnifeAttack(): void {
    if (!this.selfState || !this.selfState.alive || this.isActionLocked()) return;
    const forwardX = -Math.sin(this.camYaw);
    const forwardZ = -Math.cos(this.camYaw);
    this.pRotY = Math.atan2(forwardX, forwardZ);

    const localCrab = this.playerId ? this.crabs.get(this.playerId) : null;
    localCrab?.triggerSlash();

    this.network.send({
      type: 'knife',
      dirX: forwardX,
      dirZ: forwardZ,
    });
  }

  private handleServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'lobby_info': {
        this.onlinePlayers = msg.onlinePlayers;
        this.npcCount = msg.npcCount;
        this.leaderboard = msg.leaderboard;
        this.emitHud();
        break;
      }

      case 'welcome': {
        this.playerId = msg.playerId;
        this.voice.setSelf(msg.playerId, msg.iceServers);
        this.playerScale = msg.scale;
        this.joined = true;
        this.px = msg.spawn.x;
        this.py = msg.spawn.y;
        this.pz = msg.spawn.z;
        this.vy = 0;
        this.grounded = true;
        this.stamina = GAME_CONSTANTS.STAMINA_MAX;
        this.staminaExhausted = false;
        this.onlinePlayers = msg.onlinePlayers;
        this.npcCount = msg.npcCount;
        this.prevAlive = true;
        this.cancelCoconutAimLocal();
        this.killedByBanner = null;
        this.killedByName = null;
        this.killedByWeapon = null;
        if (msg.cinematicMs > 0) {
          // Initial join only (server sends 0 on rejoin; respawn and
          // round starts never come through welcome). Spawn arrives
          // already at drop altitude; ground is DROP_HEIGHT below it.
          this.cinematicDurationMs = this.reducedMotion
            ? GAME_CONSTANTS.CINEMATIC_JOIN_REDUCED_MS
            : msg.cinematicMs;
          this.cinematicStartedAt = performance.now();
          this.cinematicSpawnX = msg.spawn.x;
          this.cinematicSpawnZ = msg.spawn.z;
          this.cinematicGroundY = msg.spawn.y - GAME_CONSTANTS.CINEMATIC_DROP_HEIGHT;
          this.py = msg.spawn.y;
          this.grounded = false;
          this.cinematicTitlePlayed = false;
          this.cinematicFlutterPlayed = false;
          this.sound.playCinematicWhoosh();
        } else {
          this.callbacks.onFeedEvent(
            this.hint('You blended into the beach! Shoot with Left Click, Hide Gun with [E] (3s).', 'You blended into the beach! FIRE to shoot, hold HIDE GUN (3s) to bury it.'),
            'info'
          );
        }
        this.emitHud();
        break;
      }

      case 'snapshot': {
        // Leaderboard is omitted from snapshots where it did not change.
        if (msg.leaderboard) this.leaderboard = msg.leaderboard;
        if (msg.roster) {
          this.roster = new Map(msg.roster.map((r: RosterEntry) => [r.id, r.name]));
          this.voice.syncRoster(msg.roster.map((r: RosterEntry) => r.id));
        }
        this.voiceSpeakingIds = msg.crabs
          .filter((c) => c.voiceSpeaking)
          .map((c) => c.id);
        this.voice.setCanSpeak(
          this.joined && !!msg.self?.alive && !this.cinematicActive
        );
        this.voice.updateSpatial({
          selfX: this.px,
          selfZ: this.pz,
          camYaw: this.camYaw,
          selfAlive: !!msg.self?.alive,
          selfBurrowed: (msg.self?.burrowRemainingMs ?? 0) > 0,
          peers: msg.crabs
            .filter((c) => this.roster.has(c.id))
            .map((c) => ({
              id: c.id,
              x: c.x,
              z: c.z,
              alive: c.state !== 'dead',
              burrowed: c.state === 'burrowed',
            })),
        });
        this.onlinePlayers = msg.onlinePlayers;
        if (msg.round) {
          const prevMutator = this.roundState?.mutator;
          this.roundState = msg.round;
          if (prevMutator !== msg.round.mutator) {
            this.env.setFoggy(msg.round.mutator === 'fog');
          }
          // Last-10s round countdown ticks.
          if (msg.round.phase === 'playing' && msg.round.endsInMs <= GAME_CONSTANTS.ROUND_COUNTDOWN_MS) {
            const sec = Math.ceil(msg.round.endsInMs / 1000);
            if (sec !== this.lastCountdownSec && sec > 0) {
              this.lastCountdownSec = sec;
              if (this.joined) this.sound.playCountdownTick(sec <= 1);
            }
          } else {
            this.lastCountdownSec = -1;
          }
        }

        // Detect respawn so local position teleports to new server spawn cleanly
        if (msg.self) {
          const justRespawned = !this.prevAlive && msg.self.alive;
          const isReloadingNow = msg.self.reloadProgress > 0;
          if (this.prevReloading && !isReloadingNow && msg.self.ammo > 0) {
            this.sound.playReloadClick(true);
          }
          this.prevReloading = isReloadingNow;
          this.prevAlive = msg.self.alive;
          this.selfState = msg.self;
          if (this.coconutAiming) {
            if (!msg.self.alive) {
              this.cancelCoconutAimLocal();
            } else if (
              performance.now() - this.coconutAimStartedAt > 900 &&
              msg.self.coconutCookMs <= 0
            ) {
              // Server never lit it (rejected) or it fizzled at round end.
              this.cancelCoconutAimLocal();
              this.callbacks.onFeedEvent('🥥 Coconut fizzled out.', 'info');
            }
          }
          if (msg.self.alive) {
            this.killedByBanner = null;
            this.killedByName = null;
            this.killedByWeapon = null;
          }
          if (justRespawned) {
            const mySnap = msg.crabs.find((c) => c.id === this.playerId);
            if (mySnap) {
              this.px = mySnap.x;
              this.py = mySnap.y;
              this.pz = mySnap.z;
              this.vy = 0;
              this.grounded = true;
              this.playerScale = mySnap.scale;
              this.stamina = GAME_CONSTANTS.STAMINA_MAX;
              this.staminaExhausted = false;
            }
          }
        }

        this.syncCrabsFromSnapshot(msg.crabs);
        this.syncAnimalsFromSnapshot(msg.animals ?? []);
        this.syncSeagullsFromSnapshot(msg.seagulls ?? []);
        this.syncParrotsFromSnapshot(msg.parrots ?? []);
        this.syncPickupsFromSnapshot(msg.ammoBoxes ?? [], msg.shotgunPickup ?? null, msg.cigarettePacks ?? []);
        this.syncCoconutPickup(msg.coconutPickup ?? null);
        this.syncProjectiles(msg.projectiles ?? []);
        this.syncSmokeClouds(msg.smokeClouds ?? []);
        this.syncVolcano(msg.volcano ?? { phase: 'idle', phaseRatio: 0, rocks: [] });
        this.syncSupplyDrop(msg.supplyDrop ?? null);
        this.memeState = msg.meme ?? { raveEndsInMs: 0, toiletAvailable: true };
        this.island.setGoldenToiletAvailable(this.memeState.toiletAvailable);
        this.emitHud();
        break;
      }

      case 'voice_signal': {
        void this.voice.handleSignal(msg.from, msg.kind, msg.sdp, msg.candidate);
        break;
      }

      case 'events': {
        for (const ev of msg.events) {
          this.handleEffectEvent(ev);
        }
        break;
      }
    }
  }

  private syncCrabsFromSnapshot(snaps: CrabSnapshot[]): void {
    const activeIds = new Set<string>();

    for (const snap of snaps) {
      activeIds.add(snap.id);
      let crab = this.crabs.get(snap.id);
      if (!crab) {
        crab = new CrabVisual(snap.scale);
        crab.root.position.set(snap.x, snap.y, snap.z);
        crab.root.rotation.y = snap.rotY;
        this.env.scene.add(crab.root);
        this.crabs.set(snap.id, crab);
      }

      crab.setScale(snap.scale);
      crab.setHealth(snap.hp, snap.maxHp, snap.armor);
      crab.crabClass = snap.crabClass;
      crab.camo = snap.camo;
      crab.targetX = snap.x;
      crab.targetY = snap.y;
      crab.targetZ = snap.z;
      crab.targetRotY = snap.rotY;
      crab.weapon = snap.weapon;
      crab.buryProgress = snap.buryProgress;
      crab.smokeBuffed = snap.smokeBuffed;
      crab.coconutCooking = snap.coconutCooking;
      crab.parachuting = snap.parachuting;
      crab.setCosmetics(snap.shellIdx, snap.hatIdx, snap.isKing, snap.isGolden, snap.isDevil, snap.konamiShades, snap.isCoffee);
      // Devil: wings/horns/embers only, no overhead label (by design).
      const taunt = this.tauntBubbles.get(snap.id);
      if (taunt && performance.now() < taunt.until) {
        crab.setChatText(taunt.text);
      } else {
        if (taunt) this.tauntBubbles.delete(snap.id);
        // No overhead speaking bubble (Alex's call): the leaderboard
        // 🎙️ and HUD mic glow are the speaking indicators.
        crab.setChatText(snap.chatText);
      }

      // For local player, keep local movement states responsive while trusting server bury/slash/dig!
      if (snap.id !== this.playerId) {
        crab.state = snap.state;
      } else if (
        snap.state === 'bury_gun' ||
        snap.state === 'loot_box' ||
        snap.state === 'smoking' ||
        snap.state === 'burrowed' ||
        snap.state === 'knife_slash' ||
        snap.state === 'parachuting' ||
        snap.state === 'dig' ||
        snap.state === 'talk' ||
        snap.state === 'salute' ||
        snap.state === 'sit' ||
        snap.state === 'dance'
      ) {
        crab.state = snap.state;
      }
    }

    // Remove despawned / dead crabs
    for (const [id, crab] of this.crabs) {
      if (!activeIds.has(id)) {
        this.env.scene.remove(crab.root);
        crab.dispose();
        this.crabs.delete(id);
      }
    }
  }

  private syncSupplyDrop(drop: SupplyDropSnapshot | null): void {
    this.supplyDropState = drop;
    if (!drop) {
      if (this.supplyVisual) {
        this.env.scene.remove(this.supplyVisual.group);
        this.supplyVisual = null;
      }
      return;
    }
    if (!this.supplyVisual) {
      this.supplyVisual = buildSupplyCrateVisual();
      this.env.scene.add(this.supplyVisual.group);
    }
    const v = this.supplyVisual;
    v.group.position.set(drop.x, drop.y, drop.z);
    v.chute.visible = drop.state === 'falling';
    v.beam.visible = drop.state !== 'claimed';
    v.ring.visible = drop.state === 'landed';
    v.lid.rotation.x = drop.state === 'claimed' ? -1.9 : 0;
    // Red smoke flare while falling/landed so the whole beach sees it.
    const now = performance.now();
    if (drop.state !== 'claimed' && now - this.lastSupplyFlareAt > 140) {
      this.lastSupplyFlareAt = now;
      this.particles.spawnSmokePuff(drop.x, drop.y + 1.4, drop.z, 2);
    }
  }

  private syncAnimalsFromSnapshot(snaps: AnimalSnapshot[]): void {
    const activeIds = new Set<string>();
    for (const snap of snaps) {
      activeIds.add(snap.id);
      let vis = this.animals.get(snap.id);
      if (!vis) {
        vis = new WildlifeVisual(snap.kind);
        vis.snapTo(snap.x, snap.y, snap.z, snap.rotY);
        this.env.scene.add(vis.root);
        this.animals.set(snap.id, vis);
      }
      vis.targetX = snap.x;
      vis.targetY = snap.y;
      vis.targetZ = snap.z;
      vis.targetRotY = snap.rotY;
      vis.state = snap.state;
      vis.setHealth(snap.hp, snap.maxHp);
    }

    for (const [id, vis] of this.animals) {
      if (!activeIds.has(id)) {
        this.env.scene.remove(vis.root);
        vis.dispose();
        this.animals.delete(id);
      }
    }
  }

  private syncSeagullsFromSnapshot(snaps: PredatorSeagullSnapshot[]): void {
    const activeIds = new Set<string>();
    for (const s of snaps) {
      activeIds.add(s.id);
      let gull = this.predatorSeagulls.get(s.id);
      if (!gull) {
        gull = new PredatorSeagullVisual();
        gull.root.position.set(s.x, s.y, s.z);
        this.env.scene.add(gull.root);
        this.env.scene.add(gull.shadowMesh);
        this.predatorSeagulls.set(s.id, gull);
      }
      gull.targetX = s.x;
      gull.targetY = s.y;
      gull.targetZ = s.z;
      gull.targetRotY = s.rotY;
      gull.targetPitch = s.pitch;
      gull.targetId = s.targetId;
      gull.strikeTargetX = s.targetX;
      gull.strikeTargetZ = s.targetZ;
      gull.phase = s.phase;
    }

    for (const [id, gull] of this.predatorSeagulls) {
      if (!activeIds.has(id)) {
        this.env.scene.remove(gull.root);
        this.env.scene.remove(gull.shadowMesh);
        gull.dispose();
        this.predatorSeagulls.delete(id);
      }
    }
  }

  private syncParrotsFromSnapshot(snaps: ParrotSnapshot[]): void {
    const activeIds = new Set<string>();
    for (const s of snaps) {
      activeIds.add(s.id);
      let parrot = this.parrots.get(s.id);
      if (!parrot) {
        parrot = new ParrotVisual(s.colorIdx);
        parrot.root.position.set(s.x, s.y, s.z);
        parrot.targetX = s.x;
        parrot.targetY = s.y;
        parrot.targetZ = s.z;
        this.env.scene.add(parrot.root);
        this.parrots.set(s.id, parrot);
      }
      parrot.targetX = s.x;
      parrot.targetY = s.y;
      parrot.targetZ = s.z;
      parrot.targetRotY = s.rotY;
      parrot.state = s.state;
      parrot.squawking = s.squawking;
      parrot.setSquawk(
        s.squawking
          ? PARROT_SQUAWKS[Math.abs(s.id.charCodeAt(7) || 0) % PARROT_SQUAWKS.length]
          : ''
      );
    }
    for (const [id, parrot] of this.parrots) {
      if (!activeIds.has(id)) {
        this.env.scene.remove(parrot.root);
        parrot.dispose();
        this.parrots.delete(id);
      }
    }
  }

  private syncPickupsFromSnapshot(
    boxes: AmmoBoxSnapshot[],
    shotgun: ShotgunPickupSnapshot | null,
    cigPacks: CigarettePackSnapshot[] = []
  ): void {
    const activeBoxIds = new Set<string>();
    for (const b of boxes) {
      activeBoxIds.add(b.id);
      const existing = this.ammoBoxVisuals.get(b.id);
      if (!existing) {
        const vis = buildAmmoBoxVisual();
        vis.group.position.set(b.x, b.y, b.z);
        vis.group.rotation.y = b.rotY;
        this.env.scene.add(vis.group);
        this.ammoBoxVisuals.set(b.id, { ...vis, data: b });
      } else {
        existing.data = b;
        existing.group.position.set(b.x, b.y, b.z);
      }
    }
    for (const [id, entry] of this.ammoBoxVisuals) {
      if (!activeBoxIds.has(id)) {
        this.env.scene.remove(entry.group);
        (entry.ring.material as THREE.Material).dispose();
        this.ammoBoxVisuals.delete(id);
      }
    }

    if (shotgun) {
      if (!this.shotgunVisual || this.shotgunVisual.id !== shotgun.id) {
        if (this.shotgunVisual) {
          this.env.scene.remove(this.shotgunVisual.group);
          (this.shotgunVisual.ring.material as THREE.Material).dispose();
        }
        const vis = buildShotgunPickupVisual();
        vis.group.position.set(shotgun.x, shotgun.y, shotgun.z);
        this.env.scene.add(vis.group);
        this.shotgunVisual = { id: shotgun.id, ...vis, data: shotgun };
      }
    } else if (this.shotgunVisual) {
      this.env.scene.remove(this.shotgunVisual.group);
      (this.shotgunVisual.ring.material as THREE.Material).dispose();
      this.shotgunVisual = null;
    }

    // Easter-egg cigarette packs: fixed spots, hidden while consumed.
    for (const pk of cigPacks) {
      let entry = this.cigPackVisuals.get(pk.id);
      if (!entry) {
        const group = buildCigarettePackVisual();
        group.position.set(pk.x, pk.y, pk.z);
        group.rotation.y = pk.rotY;
        this.env.scene.add(group);
        entry = { group, data: pk };
        this.cigPackVisuals.set(pk.id, entry);
      } else {
        entry.data = pk;
      }
      entry.group.visible = pk.available;
    }
  }


  private syncCoconutPickup(coconut: ShotgunPickupSnapshot | null): void {
    if (coconut) {
      if (!this.coconutVisual || this.coconutVisual.id !== coconut.id) {
        if (this.coconutVisual) this.env.scene.remove(this.coconutVisual.group);
        const vis = buildCoconutPickupVisual();
        vis.group.position.set(coconut.x, coconut.y, coconut.z);
        this.env.scene.add(vis.group);
        this.coconutVisual = { id: coconut.id, ...vis, data: coconut };
      } else {
        this.coconutVisual.data = coconut;
      }
    } else if (this.coconutVisual) {
      this.env.scene.remove(this.coconutVisual.group);
      this.coconutVisual = null;
    }
  }

  private syncProjectiles(snaps: ProjectileSnapshot[]): void {
    const active = new Set<string>();
    for (const pr of snaps) {
      active.add(pr.id);
      let entry = this.projectileVisuals.get(pr.id);
      if (!entry) {
        const group = pr.kind === 'coconut' ? buildCoconutVisual(0.95) : buildSmokeBombVisual();
        group.position.set(pr.x, pr.y, pr.z);
        this.env.scene.add(group);
        entry = { group, kind: pr.kind };
        this.projectileVisuals.set(pr.id, entry);
      }
      entry.group.position.set(pr.x, pr.y, pr.z);
      entry.group.rotation.x += 0.35;
      entry.group.rotation.z += 0.22;
    }
    for (const [id, entry] of this.projectileVisuals) {
      if (!active.has(id)) {
        this.env.scene.remove(entry.group);
        this.projectileVisuals.delete(id);
      }
    }
  }

  private syncSmokeClouds(snaps: SmokeCloudSnapshot[]): void {
    const active = new Set<string>();
    for (const cl of snaps) {
      active.add(cl.id);
      if (!this.activeCloudIds.has(cl.id)) {
        this.activeCloudIds.add(cl.id);
        const durationSec = Math.max(1, cl.remainingRatio * (GAME_CONSTANTS.SMOKE_CLOUD_MS / 1000));
        this.particles.spawnSmokeCloud(cl.x, cl.y, cl.z, cl.radius, durationSec);
      }
    }
    for (const id of Array.from(this.activeCloudIds)) {
      if (!active.has(id)) this.activeCloudIds.delete(id);
    }
  }

  /** Volcano snapshot sync: lava rocks + red impact markers. */
  private syncVolcano(snap: VolcanoSnapshot): void {
    this.volcanoState = snap;
    const active = new Set<string>();
    for (const r of snap.rocks) {
      active.add(r.id);
      let entry = this.volcanoRockVisuals.get(r.id);
      if (!entry) {
        // Lava rock: dark basalt chunk with glowing cracks.
        const rock = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.85, 0),
          new THREE.MeshStandardMaterial({ color: 0x2e2622, roughness: 0.95, flatShading: true })
        );
        rock.add(body);
        const crackMat = new THREE.MeshBasicMaterial({ color: 0xff7a1e });
        for (let i = 0; i < 5; i++) {
          const crack = new THREE.Mesh(new THREE.SphereGeometry(0.16 + (i % 3) * 0.07, 6, 5), crackMat);
          const a = (i / 5) * Math.PI * 2;
          crack.position.set(Math.cos(a) * 0.72, Math.sin(i * 2.4) * 0.45, Math.sin(a) * 0.72);
          rock.add(crack);
        }
        this.env.scene.add(rock);
        // Red impact marker: translucent blast disc + outer ring +
        // shrinking inner ring that closes as impact approaches.
        const marker = new THREE.Group();
        const discMat = new THREE.MeshBasicMaterial({
          color: 0xff2a1a, transparent: true, opacity: 0.16,
          depthWrite: false, side: THREE.DoubleSide,
        });
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(GAME_CONSTANTS.VOLCANO_BLAST_RADIUS, 36), discMat
        );
        disc.rotation.x = -Math.PI / 2;
        marker.add(disc);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xff3b26, transparent: true, opacity: 0.85,
          depthWrite: false, side: THREE.DoubleSide,
        });
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(
            GAME_CONSTANTS.VOLCANO_BLAST_RADIUS - 0.32,
            GAME_CONSTANTS.VOLCANO_BLAST_RADIUS, 40
          ),
          ringMat
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.03;
        marker.add(ring);
        const innerRing = new THREE.Mesh(
          new THREE.RingGeometry(0.86, 1.0, 36),
          new THREE.MeshBasicMaterial({
            color: 0xffd23e, transparent: true, opacity: 0.95,
            depthWrite: false, side: THREE.DoubleSide,
          })
        );
        innerRing.rotation.x = -Math.PI / 2;
        innerRing.position.y = 0.06;
        marker.add(innerRing);
        // Direct-hit core marker.
        const core = new THREE.Mesh(
          new THREE.CircleGeometry(GAME_CONSTANTS.VOLCANO_DIRECT_RADIUS, 24),
          new THREE.MeshBasicMaterial({
            color: 0xff1a08, transparent: true, opacity: 0.4,
            depthWrite: false, side: THREE.DoubleSide,
          })
        );
        core.rotation.x = -Math.PI / 2;
        core.position.y = 0.045;
        marker.add(core);
        marker.position.set(r.targetX, getTerrainHeight(r.targetX, r.targetZ) + 0.09, r.targetZ);
        marker.renderOrder = 3;
        this.env.scene.add(marker);
        entry = {
          rock, marker, discMat, ringMat, innerRing,
          targetX: r.targetX, targetZ: r.targetZ,
          impactInMs: r.impactInMs, flightRatio: r.flightRatio,
          lastTrailAt: 0, lastWhistleAt: 0,
        };
        this.volcanoRockVisuals.set(r.id, entry);
      }
      entry.rock.position.set(r.x, r.y, r.z);
      entry.targetX = r.targetX;
      entry.targetZ = r.targetZ;
      entry.impactInMs = r.impactInMs;
      entry.flightRatio = r.flightRatio;
      entry.marker.position.set(
        r.targetX, getTerrainHeight(r.targetX, r.targetZ) + 0.09, r.targetZ
      );
    }
    for (const [id, entry] of this.volcanoRockVisuals) {
      if (!active.has(id)) {
        this.env.scene.remove(entry.rock);
        this.env.scene.remove(entry.marker);
        this.volcanoRockVisuals.delete(id);
      }
    }
  }

  /** Per-frame volcano visuals: rock spin/trail, marker pulse, whistle. */
  private updateVolcanoVisuals(now: number, timeSec: number): void {
    for (const entry of this.volcanoRockVisuals.values()) {
      entry.rock.rotation.x += 0.09;
      entry.rock.rotation.z += 0.07;
      const urgency = entry.flightRatio;
      entry.discMat.opacity = 0.13 + urgency * 0.17 + Math.sin(timeSec * (4 + urgency * 9)) * 0.045;
      entry.ringMat.opacity = 0.65 + urgency * 0.35;
      // Inner ring shrinks from blast radius to the direct core.
      const innerScale =
        GAME_CONSTANTS.VOLCANO_DIRECT_RADIUS +
        (1 - urgency) * (GAME_CONSTANTS.VOLCANO_BLAST_RADIUS - GAME_CONSTANTS.VOLCANO_DIRECT_RADIUS);
      entry.innerRing.scale.setScalar(Math.max(0.2, innerScale));
      if (now - entry.lastTrailAt > 55) {
        entry.lastTrailAt = now;
        this.particles.spawnLavaTrail(
          entry.rock.position.x, entry.rock.position.y, entry.rock.position.z
        );
      }
      // Whistle as the rock closes in, louder near its target.
      const d = this.joined
        ? Math.hypot(entry.targetX - this.px, entry.targetZ - this.pz)
        : 99;
      if (
        entry.impactInMs < 1500 && d < 48 &&
        now - entry.lastWhistleAt > 650
      ) {
        entry.lastWhistleAt = now;
        this.sound.playVolcanoWhistle(Math.max(0.12, 1 - d / 48), urgency);
      }
    }
  }

  private handleEffectEvent(ev: GameEffectEvent): void {
    const distToPlayer = (x: number, z: number) =>
      this.joined ? Math.hypot(x - this.px, z - this.pz) : 20;

    switch (ev.type) {
      case 'shot': {
        if (ev.weapon === 'shotgun' && ev.pellets && ev.pellets.length > 0) {
          this.particles.spawnShotgunBlast(ev.fromX, ev.fromY, ev.fromZ, ev.pellets);
        } else {
          this.particles.spawnPistolShot(
            ev.fromX,
            ev.fromY,
            ev.fromZ,
            ev.toX,
            ev.toY,
            ev.toZ
          );
        }
        if (ev.shooterId !== this.playerId) {
          this.crabs.get(ev.shooterId)?.triggerRecoil();
        }
        const d = distToPlayer(ev.fromX, ev.fromZ);
        // Silenced pistol: audible only up close. Sniper: heard island-wide.
        const vol =
          ev.weapon === 'silenced'
            ? Math.max(0, 1 - d / 18)
            : ev.weapon === 'sniper'
              ? Math.max(0.25, 1 - d / 110)
              : Math.max(0.08, 1 - d / 65);
        if (vol > 0.01) {
          if (ev.weapon === 'shotgun') this.sound.playShotgunBlast(vol);
          else if (ev.weapon === 'sniper') this.sound.playSniperShot(vol);
          else if (ev.weapon === 'm16') this.sound.playM16Shot(vol);
          else if (ev.weapon === 'silenced') this.sound.playSilencedShot(vol);
          else this.sound.playPistolShot(vol);
        }
        if (d < 16 && ev.shooterId !== this.playerId) {
          this.camShake = Math.min(0.45, this.camShake + (ev.weapon === 'shotgun' || ev.weapon === 'sniper' ? 0.25 : ev.weapon === 'silenced' ? 0.03 : 0.14) * (1 - d / 16));
        }
        // Bullet crack: shot segment passing close to (but not hitting) us.
        if (ev.shooterId !== this.playerId && this.selfState?.alive) {
          const sx = ev.toX - ev.fromX, sy = ev.toY - ev.fromY, sz = ev.toZ - ev.fromZ;
          const len2 = sx * sx + sy * sy + sz * sz;
          if (len2 > 0.01) {
            const t = Math.max(0, Math.min(1,
              ((this.px - ev.fromX) * sx + (this.py + 0.6 - ev.fromY) * sy + (this.pz - ev.fromZ) * sz) / len2));
            const cx = ev.fromX + sx * t - this.px;
            const cy = ev.fromY + sy * t - (this.py + 0.6);
            const cz = ev.fromZ + sz * t - this.pz;
            const miss = Math.hypot(cx, cy, cz);
            if (miss > 0.9 && miss < 2.4) {
              this.sound.playBulletCrack(1 - (miss - 0.9) / 1.5);
            }
          }
        }
        break;
      }

      case 'slash': {
        this.particles.spawnKnifeSlash(ev.x, ev.y, ev.z, ev.rotY);
        const crab = this.crabs.get(ev.attackerId);
        crab?.triggerSlash();
        const d = distToPlayer(ev.x, ev.z);
        if (d < 28) {
          this.sound.playKnifeSlash(Math.max(0.15, 1 - d / 28));
        }
        break;
      }

      case 'hit': {
        this.particles.spawnHitSparks(
          ev.x, ev.y, ev.z, ev.weapon, ev.dirX ?? 0, ev.dirY ?? 0.3, ev.dirZ ?? 0, ev.zone
        );
        const victimCrab = this.crabs.get(ev.victimId);
        victimCrab?.triggerHitFlinch();
        this.animals.get(ev.victimId)?.triggerHitFlinch();

        if (ev.attackerId === this.playerId) {
          if ((ev.armorDamage ?? 0) > 0) this.sound.playArmorHit();
          this.sound.playShellCrack(ev.damage);
          if (ev.headshot) this.sound.playHeadshot();
          else this.sound.playHitmarker();
          this.callbacks.onHitmarker(ev.victimIsPlayer, ev.headshot);
          if (ev.headshot) {
            this.callbacks.onBigBanner('HEADSHOT!', 'Clean shot through the eyestalks!', 'victory');
          }
        }
        if (ev.victimId === this.playerId) {
          this.sound.playDamageTaken();
          this.callbacks.onDamageFlash();
          this.camShake = Math.min(0.7, this.camShake + (ev.headshot ? 0.55 : 0.4));
          // Knockback shove away from the shooter.
          if (ev.dirX !== undefined && ev.dirZ !== undefined) {
            const shove = ev.weapon === 'shotgun' ? 5.2 : 3.4;
            this.knockVx += ev.dirX * shove;
            this.knockVz += ev.dirZ * shove;
          }
        }
        break;
      }

      case 'seagull_swoop': {
        const d = distToPlayer(ev.x, ev.z);
        if (d < 75) {
          this.sound.playSeagullScreech(Math.max(0.22, 1 - d / 75));
        }
        if (ev.isStrike) {
          this.particles.spawnFeatherBurst(ev.x, ev.y, ev.z);
          if (ev.dodged && ev.targetId === this.playerId) {
            this.sound.playBuryDone();
            this.callbacks.onBigBanner(
              'SEAGULL DODGED!',
              'Burrowed or perfectly timed roll — it missed!',
              'stealth'
            );
          } else if (d < 14) {
            this.camShake = Math.min(0.4, this.camShake + 0.16 * (1 - d / 14));
          }
        } else if (ev.targetId === this.playerId) {
          this.callbacks.onBigBanner(
            'SEAGULL LOCKED ON!',
            this.hint('It tracks you — burrow [Q], or roll [V] at the last instant!', 'It tracks you — BURROW, or ROLL in the green!'),
            'danger'
          );
        }
        break;
      }

      case 'kill': {
        if (ev.animal) {
          // Animal kill (parrot/seagull/wildlife): 0 points,
          // -1 karma popup arrives as its own event for the killer.
          if (ev.animal === 'parrot' || ev.animal === 'seagull') {
            this.particles.spawnAnimalFeatherBurst(ev.x, ev.y, ev.z, ev.animal, ev.animalColorIdx ?? 0);
            if (ev.animal === 'parrot') this.sound.playParrotSquawk(0.7);
            else this.sound.playSeagullScreech(0.7);
          } else {
            this.particles.spawnAnimalDeathBurst(ev.x, ev.y, ev.z, ev.dirX ?? 0, ev.dirZ ?? 1);
          }
          const icon =
            ev.animal === 'parrot' ? '🦜' :
            ev.animal === 'seagull' ? '🦅' :
            ev.animal === 'turtle' ? '🐢' :
            ev.animal === 'snake' ? '🐍' : '🦎';
          const label =
            ev.animal === 'parrot' ? 'snitch parrot' :
            ev.animal === 'seagull' ? 'seagull' :
            ANIMAL_NAMES[ev.animal];
          if (ev.killerId === this.playerId) {
            this.callbacks.onHitmarker(false, false);
            this.callbacks.onFeedEvent(
              `${icon} You killed a ${label}. The island saw that.`,
              'npc'
            );
          } else {
            this.callbacks.onFeedEvent(
              `${ev.killerName} killed a ${icon} ${label}!`,
              'npc'
            );
          }
          break;
        }
        // Remember the shell spot: [F] pays respects here for 30s.
        this.corpseSpots.push({
          x: ev.x, z: ev.z,
          until: performance.now() + GAME_CONSTANTS.CORPSE_TTL_MS,
        });
        if (this.corpseSpots.length > 40) this.corpseSpots.shift();
        this.particles.spawnCrabRagdoll(
          ev.x,
          ev.y,
          ev.z,
          ev.victimScale ?? 1.0,
          ev.dirX ?? 0,
          ev.dirY ?? 0.4,
          ev.dirZ ?? 1,
          ev.weapon,
          ev.victimIsPlayer
        );
        const isSelfKiller = ev.killerId === this.playerId;
        const isSelfVictim = ev.victimId === this.playerId;
        this.sound.playKill(ev.victimIsPlayer, isSelfKiller);
        if (isSelfKiller) {
          this.sound.playKillConfirm(!!ev.headshot);
          this.hitstopUntil = performance.now() + (ev.headshot ? 60 : 42);
          this.callbacks.onHitmarker(ev.victimIsPlayer, ev.headshot);
          this.camShake = Math.min(0.5, this.camShake + (ev.victimIsPlayer ? 0.25 : 0.12));
        }

        const weaponWord =
          ev.weapon === 'shotgun'
            ? 'blunderbuss shotgun'
            : ev.weapon === 'pistol'
            ? 'pirate pistol'
            : ev.weapon === 'sniper'
            ? 'sniper rifle'
            : ev.weapon === 'm16'
            ? 'M16'
            : ev.weapon === 'silenced'
            ? 'silenced pistol'
            : ev.weapon === 'knife'
            ? 'small knife'
            : ev.weapon === 'coconut'
            ? 'coconut bomb'
            : ev.weapon === 'kraken'
            ? 'the Kraken'
            : ev.weapon === 'volcano'
            ? 'the volcano'
            : 'diving seagull';
        if (ev.victimIsPlayer) {
          this.callbacks.onFeedEvent(
            ev.devilBounty
              ? `😈 ${ev.killerName} slew THE DEVIL ${ev.victimName ?? ''}! Bounty claimed${ev.points ? ` +${ev.points}` : ''}`
              : `${ev.killerName} wasted ${ev.victimName ?? 'a player'} (${weaponWord}${ev.headshot ? ' HEADSHOT' : ''})${
                  ev.points ? ` +${ev.points}` : ''
                }`,
            'player'
          );
          if (ev.devilBounty && isSelfKiller) {
            this.callbacks.onBigBanner(
              '😈 DEVIL SLAIN!',
              `Bounty claimed: +${ev.points ?? 0} points. The beach breathes again.`,
              'victory'
            );
          }
          if (isSelfKiller) {
            this.callbacks.onBigBanner(
              ev.headshot ? 'HEADSHOT ELIMINATION!' : 'REAL PLAYER ELIMINATED!',
              this.hint(`${ev.victimName ?? 'Rival Crab'} down! Hold [E] to hide your gun!`, `${ev.victimName ?? 'Rival Crab'} down! Hold HIDE GUN to bury it!`),
              'victory'
            );
          }
          if (isSelfVictim) {
            this.clearConcussion();
            this.holdingBuryKey = false;
            this.holdingSmokeKey = false;
            this.holdingSupplyKey = false;
            this.mouseFireHeld = false;
            this.isAiming = false;
            this.cancelCoconutAimLocal();
            const suicide = ev.killerId === this.playerId;
            this.killedByBanner = `Eliminated by ${ev.killerName} (${weaponWord})`;
            this.killedByName = suicide ? 'your own coconut bomb' : ev.killerName;
            this.killedByWeapon = suicide
              ? 'cooked too long'
              : ev.headshot ? `${weaponWord} · headshot` : weaponWord;
            this.callbacks.onBigBanner(
              'SHELL SHATTERED!',
              `Taken out by ${ev.killerName}`,
              'danger'
            );
          }
        } else if (ev.coffee) {
          // Monday coffee crab: the whole beach judges you.
          this.callbacks.onFeedEvent(
            isSelfKiller
              ? '☕ You killed the Monday crab. He just wanted coffee. (-2 karma)'
              : `☕ ${ev.killerName} killed the Monday crab. He just wanted coffee!`,
            'npc'
          );
          if (isSelfKiller) {
            this.callbacks.onBigBanner(
              '☕ HE JUST WANTED COFFEE',
              'Monday crab down. The island will remember this.',
              'danger'
            );
          }
        } else if (isSelfKiller) {
          this.callbacks.onFeedEvent(
            ev.golden
              ? `👑 GOLDEN CRAB CAUGHT! (+${ev.points ?? 15})`
              : ev.headshot
                ? `HEADSHOT! Destroyed an innocent beach crab (+${ev.points ?? 1})`
                : `Destroyed an innocent beach crab (+${ev.points ?? 1})`,
            'npc'
          );
          if (ev.golden) {
            this.particles.spawnConfetti(ev.x, ev.y, ev.z, 70);
            this.sound.playGoldenChime();
            this.callbacks.onBigBanner('GOLDEN CRAB!', `+${ev.points ?? 15} points — bury the evidence!`, 'victory');
          }
          if (ev.headshot) {
            this.callbacks.onBigBanner('HEADSHOT!', 'One shot, one crab. Bury the evidence!', 'victory');
          }
        }
        break;
      }

      case 'bury_complete': {
        this.particles.spawnBuriedGunMound(ev.x, ev.y, ev.z);
        if (ev.crabId === this.playerId) {
          this.holdingBuryKey = false;
          this.sound.playBuryDone();
          this.callbacks.onBigBanner(
            'WEAPON HIDDEN',
            'You blend right back into the beach.',
            'stealth'
          );
        }
        break;
      }

      case 'box_looted': {
        this.particles.spawnGoldenBurst(ev.x, ev.y, ev.z);
        if (ev.crabId === this.playerId) {
          this.holdingLootKey = false;
          this.sound.playTreasureChime();
          this.callbacks.onBigBanner(
            this.selfState?.crabClass === 'assassin' ? '+2 CLIPS · +1 SMOKE BOMB!' : '+1 MAG · +1 SMOKE BOMB!',
            this.hint('Treasure box looted — [R] reload · [G] smoke bomb (max 1).', 'Treasure box looted — ↻ reloads your gun.'),
            'victory'
          );
        }
        break;
      }

      case 'supply_drop': {
        this.sound.playSupplyDrop();
        this.callbacks.onBigBanner(
          '📦 SUPPLY DROP INBOUND!',
          'Parachuting in with a red flare — full HP, armor and ammo. Hold [E] 6s to unpack!',
          'victory'
        );
        this.callbacks.onFeedEvent('📦 Supply drop inbound! Follow the red flare/beam.', 'info');
        break;
      }

      case 'supply_claimed': {
        this.particles.spawnGoldenBurst(ev.x, ev.y + 1, ev.z);
        this.particles.spawnConfetti(ev.x, ev.y + 1, ev.z, 50);
        if (ev.crabId === this.playerId) {
          this.holdingSupplyKey = false;
          this.sound.playTreasureChime();
          this.callbacks.onBigBanner(
            '📦 FULLY RESTOCKED!',
            'Full HP · 50 armor · full ammo. Now blend back in!',
            'victory'
          );
        } else {
          this.callbacks.onFeedEvent(`📦 ${ev.name} claimed the supply drop!`, 'info');
        }
        break;
      }

      case 'smoke_complete': {
        this.particles.spawnSmokePuff(ev.x, ev.y + 1.0, ev.z, 7);
        if (ev.crabId === this.playerId) {
          this.holdingSmokeKey = false;
          this.stamina = GAME_CONSTANTS.STAMINA_MAX;
          this.staminaExhausted = false;
          this.sound.playBuryDone();
          this.callbacks.onBigBanner(
            '🚬 SMOKE BREAK',
            'Unlimited stamina · +25% speed · focus — 45s. Mind the -1 HP/s.',
            'stealth'
          );
        }
        break;
      }

      case 'shotgun_picked': {
        this.particles.spawnGoldenBurst(ev.x, ev.y, ev.z);
        if (ev.crabId === this.playerId) {
          this.sound.playTreasureChime();
          this.callbacks.onBigBanner(
            'SHOTGUN FOUND!',
            '3 shells · Devastating close-range 1-hit KO!',
            'victory'
          );
        }
        break;
      }


      case 'throw': {
        if (ev.crabId !== this.playerId) {
          const d = distToPlayer(ev.x, ev.z);
          if (d < 30) this.sound.playThrowWhoosh();
        }
        break;
      }

      case 'smoke_cloud': {
        // Visual cloud itself is spawned from the snapshot sync (so late
        // joiners see it too); here just the hiss.
        const d = distToPlayer(ev.x, ev.z);
        if (d < 45) this.sound.playSmokeHiss(Math.max(0.1, 1 - d / 45));
        break;
      }

      case 'explosion': {
        this.particles.spawnExplosion(ev.x, ev.y, ev.z, ev.radius);
        const d = distToPlayer(ev.x, ev.z);
        this.sound.playExplosion(Math.max(0.1, 1 - d / 95));
        if (d < ev.radius + 16) {
          const shakePower = 1.25 * Math.pow(1 - d / (ev.radius + 16), 1.4);
          this.camShake = Math.min(1.25, this.camShake + shakePower);
        }
        // Concussion for survivors near the blast (Battlefield-style):
        // dizziness + camera sway/roll + edge blur + ringing for 5s,
        // stronger the closer you were. Burrowed crabs are sheltered;
        // rolling halves it outside the lethal core. If the blast kills
        // us, the kill handler clears this immediately after.
        if (this.selfState?.alive && (this.selfState.burrowRemainingMs ?? 0) <= 0) {
          let peak = concussionIntensity(d);
          const rollingNow = performance.now() < this.rollEndTime;
          if (rollingNow && d > GAME_CONSTANTS.COCONUT_LETHAL_RADIUS) peak *= 0.5;
          if (peak > 0.04) {
            const nowMs = performance.now();
            this.concussionPeak = Math.max(this.currentConcussion(nowMs), peak);
            this.concussionStartedAt = nowMs;
            this.sound.playConcussionRing(peak);
            this.sound.setConcussionMuffle(peak);
            this.concussionMuffleApplied = peak;
            this.emitHud();
          }
        }
        // Blast knockback shove for the local player.
        if (this.selfState?.alive && d < ev.radius && d > 0.01) {
          const power = GAME_CONSTANTS.COCONUT_KNOCKBACK * (1 - d / ev.radius);
          this.knockVx += ((this.px - ev.x) / d) * power;
          this.knockVz += ((this.pz - ev.z) / d) * power;
          this.vy = Math.max(this.vy, 5.5 * (1 - d / ev.radius));
          this.grounded = false;
        }
        break;
      }

      case 'coconut_picked': {
        this.particles.spawnGoldenBurst(ev.x, ev.y, ev.z);
        if (ev.crabId === this.playerId) {
          this.sound.playTreasureChime();
          this.callbacks.onBigBanner(
            '🥥 COCONUT BOMB!',
            this.hint('Hold [H], mouse aims the target — release to throw. It cooks for 3s: hold too long and it explodes in your claw!', 'Hold 🥥, slide to aim the target — release to throw. It cooks for 3s: hold too long and it explodes in your claw!'),
            'victory'
          );
        }
        break;
      }

      case 'streak': {
        const names: Record<number, string> = {
          2: 'DOUBLE KILL!', 3: 'TRIPLE KILL!', 4: 'QUAD KILL!', 5: 'RAMPAGE!',
        };
        const title = names[Math.min(5, ev.streak)] ?? 'RAMPAGE!';
        if (ev.crabId === this.playerId) {
          this.sound.playStreak(ev.streak);
          this.callbacks.onBigBanner(
            ev.headshot ? `🎯 ${title}` : title,
            `${ev.streak} kills chained! Bonus points on player kills.`,
            'victory'
          );
        } else {
          this.callbacks.onFeedEvent(`${ev.killerName} is on a ${ev.streak} kill streak!`, 'player');
        }
        break;
      }

      case 'round_end': {
        this.sound.playFanfare();
        const winnerCrab = ev.winnerId ? this.crabs.get(ev.winnerId) : null;
        if (winnerCrab) {
          this.particles.spawnConfetti(
            winnerCrab.root.position.x, winnerCrab.root.position.y + 1,
            winnerCrab.root.position.z, 110
          );
        }
        if (ev.winnerId === this.playerId) {
          this.callbacks.onBigBanner('👑 KING CRAB!', 'You won the round! Golden shell next round.', 'victory');
        }
        this.callbacks.onRoundEnd(ev.winnerName, ev.standings, ev.roundNumber);
        break;
      }

      case 'round_start': {
        const mut = MUTATORS.find((m) => m.id === ev.mutator);
        this.callbacks.onBigBanner(
          `ROUND ${ev.roundNumber}`,
          `${mut ? `${mut.name} — ${mut.desc}` : ''}${ev.kingName ? ` · 👑 ${ev.kingName} reigns` : ''}`,
          'stealth'
        );
        break;
      }

      case 'final_minute': {
        this.sound.playFinalMinute();
        this.callbacks.onBigBanner(
          '⏰ FINAL MINUTE!',
          'DOUBLE POINTS · angry seagulls · golden crab inbound!',
          'danger'
        );
        break;
      }

      case 'golden_spawn': {
        this.sound.playGoldenChime();
        this.callbacks.onBigBanner(
          '👑 GOLDEN CRAB SPOTTED!',
          'Catch it for +15 points before it escapes!',
          'victory'
        );
        break;
      }

      case 'taunt': {
        const d = distToPlayer(ev.x, ev.z);
        if (d <= GAME_CONSTANTS.TAUNT_RADIUS) {
          this.tauntBubbles.set(ev.crabId, {
            text: TAUNTS[Math.max(0, Math.min(TAUNTS.length - 1, ev.tauntIdx))],
            until: performance.now() + 2400,
          });
          const crab = this.crabs.get(ev.crabId);
          crab?.setChatText(TAUNTS[ev.tauntIdx] ?? '');
          this.sound.playTauntSqueak(ev.tauntIdx, Math.max(0.1, 1 - d / GAME_CONSTANTS.TAUNT_RADIUS));
        }
        break;
      }


      case 'kraken_bubbles': {
        this.particles.spawnKrakenBubbles(ev.x, ev.z, ev.intensity);
        if (ev.intensity > 0.55 && Math.random() < 0.5) {
          this.particles.spawnWaterRipple(ev.x, ev.z);
        }
        break;
      }

      case 'kraken_warn': {
        const kraken = new KrakenVisual(ev.x, ev.z);
        // Tentacle emerges seaward: knock direction is toward shore, which
        // we approximate from island center until the strike event lands.
        const len = Math.hypot(ev.x, ev.z) || 1;
        kraken.setKnockDirection(-ev.x / len, -ev.z / len);
        this.env.scene.add(kraken.group);
        this.krakenVisuals.push(kraken);
        this.pendingKraken = kraken;
        const d = distToPlayer(ev.x, ev.z);
        this.sound.playKrakenRumble(Math.max(0.15, 1 - d / 70));
        this.particles.spawnWaterSplash(ev.x, 0.05, ev.z, 10);
        this.particles.spawnWaterRipple(ev.x, ev.z);
        if (ev.targetId === this.playerId) {
          this.callbacks.onBigBanner(
            '🐙 SOMETHING STIRS BELOW…',
            'GET OUT OF THE WATER!',
            'danger'
          );
          this.camShake = Math.min(0.5, this.camShake + 0.3);
        }
        break;
      }

      case 'kraken_strike': {
        const kraken = this.pendingKraken ?? new KrakenVisual(ev.x, ev.z);
        if (!this.pendingKraken) {
          this.env.scene.add(kraken.group);
          this.krakenVisuals.push(kraken);
        }
        this.pendingKraken = null;
        kraken.setKnockDirection(ev.knockDirX, ev.knockDirZ);
        kraken.beginStrike();
        const d = distToPlayer(ev.x, ev.z);
        // Splash lands with the fast tentacle slap (~0.3s into the animation).
        window.setTimeout(() => {
          this.particles.spawnWaterSplash(ev.x, 0.05, ev.z, 26);
          this.particles.spawnWaterRipple(ev.x, ev.z);
          this.particles.spawnWaterRipple(ev.x + ev.knockDirX * 2, ev.z + ev.knockDirZ * 2);
          this.sound.playKrakenSlap(Math.max(0.1, 1 - d / 75));
          if (d < 22) this.camShake = Math.min(0.85, this.camShake + 0.55 * (1 - d / 22));
        }, 300);
        if (ev.hit && ev.targetId === this.playerId && this.selfState?.alive) {
          // Kicked toward shore, out of the water.
          this.knockVx += ev.knockDirX * ev.knockPower;
          this.knockVz += ev.knockDirZ * ev.knockPower;
          this.vy = Math.max(this.vy, 7.5);
          this.grounded = false;
          this.callbacks.onBigBanner(
            '🐙 THE KRAKEN!',
            'Instant kill. The sea is not a hiding spot.',
            'danger'
          );
        } else if (!ev.hit && ev.targetId === this.playerId) {
          this.callbacks.onBigBanner(
            '🐙 KRAKEN DODGED!',
            'It slapped empty water. Stay on the sand a while.',
            'stealth'
          );
        }
        break;
      }

      case 'karma': {
        // Hidden karma: only the killer sees the popup.
        if (ev.crabId === this.playerId) {
          this.sound.playDevilSting(ev.reason === 'coffee' ? 0.45 : 0.22);
          this.callbacks.onKarmaPopup(ev.delta);
        }
        break;
      }

      case 'konami': {
        const d = distToPlayer(ev.x, ev.z);
        if (d < 45) this.sound.playKonamiSting();
        this.particles.spawnConfetti(ev.x, ev.y, ev.z, 36);
        if (ev.crabId === this.playerId) {
          this.callbacks.onBigBanner(
            '🕶️ DEAL WITH IT',
            'Pixel sunglasses equipped. Yours until death.',
            'victory'
          );
        } else {
          this.callbacks.onFeedEvent(`🕶️ ${ev.name} entered the code. DEAL WITH IT.`, 'player');
        }
        break;
      }

      case 'rave_start': {
        this.sound.startRaveBeat(ev.durationMs);
        this.callbacks.onBigBanner(
          '🦀 CRAB RAVE 🦀',
          `${ev.name} started the party! Every crab dances — taunt [1-4] to join in!`,
          'victory'
        );
        this.callbacks.onFeedEvent(`🦀 ${ev.name} started a CRAB RAVE at the wreck!`, 'player');
        break;
      }

      case 'respects': {
        const d = distToPlayer(ev.x, ev.z);
        if (d < 40) this.sound.playSadTrombone(Math.max(0.15, 1 - d / 40));
        const crab = this.crabs.get(ev.crabId);
        crab?.setChatText('F');
        if (ev.crabId === this.playerId) {
          this.callbacks.onFeedEvent(
            `🫡 Respects paid. (${ev.total} this round)`,
            'info'
          );
        } else if (d < 30) {
          this.callbacks.onFeedEvent(`🫡 ${ev.name} paid respects. F.`, 'info');
        }
        break;
      }

      case 'royal_flush': {
        const d = distToPlayer(ev.x, ev.z);
        this.sound.playRoyalFlush(Math.max(0.15, 1 - d / 70));
        this.particles.spawnConfetti(ev.x, ev.y, ev.z, 80);
        this.particles.spawnGoldenBurst(ev.x, ev.y + 0.8, ev.z);
        if (ev.crabId === this.playerId) {
          this.callbacks.onBigBanner(
            '👑 ROYAL FLUSH',
            `The golden throne pays +${ev.points} points. Majestic.`,
            'victory'
          );
        } else {
          this.callbacks.onFeedEvent(
            `👑 ${ev.name} claimed the ROYAL FLUSH (+${ev.points})!`,
            'player'
          );
        }
        break;
      }

      case 'devil_transform': {
        const d = distToPlayer(ev.x, ev.z);
        this.sound.playDevilSting(Math.max(0.15, 1 - d / 80));
        for (let i = 0; i < 14; i++) this.particles.spawnEmber(ev.x, ev.y, ev.z);
        if (ev.crabId === this.playerId) {
          this.callbacks.onBigBanner(
            '😈 YOU ARE THE DEVIL',
            'Two animals killed. Horns, wings, bounty on your shell — until death.',
            'danger'
          );
          this.camShake = Math.min(0.7, this.camShake + 0.4);
        } else {
          this.callbacks.onBigBanner(
            '😈 THE DEVIL WALKS',
            `${ev.name} killed two animals. Slay them for the +${GAME_CONSTANTS.DEVIL_BOUNTY_POINTS} bounty!`,
            'danger'
          );
          this.callbacks.onFeedEvent(`😈 ${ev.name} HAS BECOME THE DEVIL`, 'player');
        }
        break;
      }

      case 'parrot_squawk': {
        const d = distToPlayer(ev.x, ev.z);
        if (d <= GAME_CONSTANTS.PARROT_NOISE_RADIUS) {
          this.sound.playParrotSquawk(Math.max(0.08, 1 - d / GAME_CONSTANTS.PARROT_NOISE_RADIUS));
        }
        if (ev.targetId === this.playerId && performance.now() - this.lastParrotFeedAt > 6000) {
          this.lastParrotFeedAt = performance.now();
          this.callbacks.onFeedEvent(this.hint('🦜 A parrot is snitching on your exposed gun! Bury it [E]!', '🦜 A parrot is snitching on your exposed gun! Hold HIDE GUN!'), 'info');
        }
        break;
      }

      case 'volcano_warning': {
        this.sound.playVolcanoRumble(1);
        this.camShake = Math.min(0.55, this.camShake + 0.32);
        this.callbacks.onBigBanner(
          '🌋 THE VOLCANO AWAKENS',
          'Lava rocks incoming — watch the red markers and MOVE!',
          'danger'
        );
        this.callbacks.onFeedEvent('🌋 The offshore volcano is rumbling…', 'info');
        break;
      }

      case 'volcano_eruption': {
        this.particles.spawnVolcanoEruption(ev.x, ev.y, ev.z);
        this.sound.playVolcanoEruption(1);
        this.camShake = Math.min(0.8, this.camShake + 0.5);
        this.callbacks.onBigBanner(
          '🌋 ERUPTION!',
          this.hint(`${ev.rockCount} lava rocks inbound — direct hit = instant death, burrow [Q] to hide!`, `${ev.rockCount} lava rocks inbound — direct hit = instant death, BURROW to hide!`),
          'danger'
        );
        break;
      }

      case 'volcano_impact': {
        this.particles.spawnVolcanoImpact(ev.x, ev.y, ev.z, ev.radius);
        const d = distToPlayer(ev.x, ev.z);
        this.sound.playExplosion(Math.max(0.12, 1 - d / 85));
        if (d < ev.radius + 15) {
          const shakePower = 1.15 * Math.pow(1 - d / (ev.radius + 15), 1.4);
          this.camShake = Math.min(1.15, this.camShake + shakePower);
        }
        // Concussion + knockback for survivors, like a coconut blast.
        if (this.selfState?.alive && (this.selfState.burrowRemainingMs ?? 0) <= 0) {
          // Scale into concussionIntensity's coconut-radius curve.
          let peak = concussionIntensity(d * (GAME_CONSTANTS.CONCUSSION_RADIUS / ev.concussionRadius));
          const rollingNow = performance.now() < this.rollEndTime;
          if (rollingNow && d > GAME_CONSTANTS.VOLCANO_DIRECT_RADIUS) peak *= 0.5;
          if (peak > 0.04) {
            const nowMs = performance.now();
            this.concussionPeak = Math.max(this.currentConcussion(nowMs), peak);
            this.concussionStartedAt = nowMs;
            this.sound.playConcussionRing(peak);
            this.sound.setConcussionMuffle(peak);
            this.concussionMuffleApplied = peak;
            this.emitHud();
          }
          if (d < ev.radius && d > 0.01) {
            const power = GAME_CONSTANTS.VOLCANO_KNOCKBACK * (1 - d / ev.radius);
            this.knockVx += ((this.px - ev.x) / d) * power;
            this.knockVz += ((this.pz - ev.z) / d) * power;
            this.vy = Math.max(this.vy, 6 * (1 - d / ev.radius));
            this.grounded = false;
          }
        }
        break;
      }

      case 'dodge': {
        this.particles.spawnSandPuff(ev.x, ev.y, ev.z, 6, 1.1);
        if (ev.crabId === this.playerId) {
          this.sound.playRoll();
          this.callbacks.onBigBanner('DODGED!', 'Evaded attack with a clutch roll!', 'stealth');
        }
        break;
      }
    }
  }

  private getInputMoveDirection(): { x: number; z: number; len: number; f: number; r: number; magnitude: number } {
    let f = 0;
    let r = 0;
    let magnitude = 1;
    if (this.touchMoveMagnitude > 0) {
      // Analog stick: unit direction components + deflection.
      f = this.touchMoveF;
      r = this.touchMoveR;
      magnitude = this.touchMoveMagnitude;
    } else {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) r += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) r -= 1;
    }

    const fwdX = -Math.sin(this.camYaw);
    const fwdZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    const mx = fwdX * f + rightX * r;
    const mz = fwdZ * f + rightZ * r;
    const len = Math.hypot(mx, mz);
    if (len < 0.001) return { x: 0, z: 0, len: 0, f: 0, r: 0, magnitude: 0 };
    return { x: mx / len, z: mz / len, len: 1, f, r, magnitude };
  }

  private updateLocalPlayer(dt: number, now: number): void {
    if (!this.joined || !this.selfState?.alive || !this.playerId) return;

    // Cinematic join drop: hang high during the swoop/title, then
    // descend under canopy to the spawn. Position is reported at
    // 20Hz like normal input (state 'parachuting') so other players
    // watch the descent; the server clamps drift to the spawn anchor
    // and altitude to the drop height while protection runs.
    if (this.cinematicActive) {
      const t = this.cinematicT(now);
      if (!this.cinematicTitlePlayed && t >= 0.12) {
        this.cinematicTitlePlayed = true;
        this.sound.playTitleSting();
      }
      if (!this.cinematicFlutterPlayed && t >= 0.34) {
        this.cinematicFlutterPlayed = true;
        this.sound.playParachuteFlutter();
      }
      const dropT = Math.max(0, Math.min(1, (t - 0.32) / 0.65));
      const dropEase = dropT * dropT * (3 - 2 * dropT);
      const height = GAME_CONSTANTS.CINEMATIC_DROP_HEIGHT * (1 - dropEase);
      // Gentle pendulum drift around the spawn point.
      const sway = Math.sin(now / 620) * 1.1 * (1 - dropEase * 0.6);
      const swayZ = Math.cos(now / 740) * 0.8 * (1 - dropEase * 0.6);
      this.px = this.cinematicSpawnX + sway;
      this.pz = this.cinematicSpawnZ + swayZ;
      this.py = this.cinematicGroundY + height;
      this.pRotY = Math.atan2(-this.cinematicSpawnX, -this.cinematicSpawnZ);
      const myCrab = this.crabs.get(this.playerId);
      if (myCrab) {
        myCrab.root.position.set(this.px, this.py, this.pz);
        myCrab.root.rotation.y = this.pRotY;
        myCrab.state = 'parachuting';
        myCrab.parachuting = true;
      }
      if (now - this.lastNetSend >= 50) {
        this.lastNetSend = now;
        this.network.send({
          type: 'input',
          x: Math.round(this.px * 100) / 100,
          y: Math.round(this.py * 100) / 100,
          z: Math.round(this.pz * 100) / 100,
          rotY: Math.round(this.pRotY * 100) / 100,
          state: 'parachuting',
        });
      }
      if (t >= 1) this.finishCinematic(false);
      return;
    }

    const isLocked = this.isChannelLocked();
    const isRolling = !isLocked && !this.coconutAiming && now < this.rollEndTime;
    const move = this.getInputMoveDirection();
    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const touchTier = this.touchMoveMagnitude > 0 ? stickTier(move.magnitude) : 'idle';

    // Detect nearby edible beach food (seaweed or starfish) for faster stamina recovery!
    this.nearbyFood = getNearbyFoodAt(this.px, this.pz);

    // Disable ADS zoom while locked in place, dead, or out of firearm ammo
    const canAim =
      this.isAiming &&
      !this.coconutAiming &&
      !isLocked &&
      !isRolling &&
      (this.selfState.shotgunAmmo > 0 || this.selfState.ammo > 0 || this.selfState.clips > 0);
    if (!canAim && this.isAiming && (isLocked || isRolling)) {
      this.isAiming = false;
    }

    // Easter-egg buff: unlimited stamina (bar pinned full, never exhausted).
    const buffed = this.smokeBuffed;
    if (buffed) {
      this.stamina = GAME_CONSTANTS.STAMINA_MAX;
      this.staminaExhausted = false;
    }

    // Hold Shift while moving to Sprint (exact 3 seconds full stamina; pauses while aiming!)
    const wantsSprint =
      !isLocked && !this.coconutAiming && !isRolling && !this.crouchCover && !canAim && (shiftHeld || touchTier === 'sprint') && move.len > 0.01;
    if (wantsSprint && (buffed || (!this.staminaExhausted && this.stamina > 0))) {
      this.isSprinting = true;
      if (!buffed) {
        this.stamina = Math.max(0, this.stamina - GAME_CONSTANTS.STAMINA_SPRINT_DRAIN_PER_SEC * dt);
      }
      if (!buffed && this.stamina <= 0.1) {
        this.stamina = 0;
        this.staminaExhausted = true;
        this.isSprinting = false;
      }
    } else {
      this.isSprinting = false;
      if (!isRolling) {
        const regenRate = this.nearbyFood
          ? GAME_CONSTANTS.STAMINA_REGEN_FOOD
          : GAME_CONSTANTS.STAMINA_REGEN_SLOW;
        this.stamina = Math.min(GAME_CONSTANTS.STAMINA_MAX, this.stamina + regenRate * dt);
        if (this.staminaExhausted && this.stamina >= 18) {
          this.staminaExhausted = false;
        }
      }
    }

    let localState: 'idle' | 'walk' | 'jump' | 'roll' | 'cover' = 'idle';

    // Apply physical gunshot recoil knockback impulse with crisp damping
    if (Math.hypot(this.knockVx, this.knockVz) > 0.05) {
      this.px += this.knockVx * dt;
      this.pz += this.knockVz * dt;
      const damp = Math.max(0, 1 - dt * 11);
      this.knockVx *= damp;
      this.knockVz *= damp;
    }

    if (isLocked) {
      // Strictly immobilized while holding E to bury weapon or loot an ammo treasure box!
      localState = 'idle';
    } else if (isRolling) {
      localState = 'roll';
      const rollDepth = Math.max(0, -getTerrainHeight(this.px, this.pz));
      const rollSpeed =
        GAME_CONSTANTS.ROLL_SPEED *
        classSpeedMultiplier(this.selfState.crabClass) *
        (buffed ? GAME_CONSTANTS.SMOKE_SPEED_MULTIPLIER : 1) *
        Math.max(0.6, 1 - rollDepth * 0.45);
      this.px += this.rollDirX * rollSpeed * dt;
      this.pz += this.rollDirZ * rollSpeed * dt;
    } else if (move.len > 0.01) {
      localState = this.crouchCover ? 'cover' : 'walk';
      const blendWalk =
        this.keys.has('AltLeft') || this.keys.has('AltRight') || this.keys.has('ControlLeft') ||
        touchTier === 'blend';
      const baseSpeed = this.crouchCover
        ? GAME_CONSTANTS.BLEND_WALK_SPEED * 0.92
        : canAim
        ? GAME_CONSTANTS.WALK_SPEED * 0.65
        : this.isSprinting
        ? GAME_CONSTANTS.SPRINT_SPEED
        : blendWalk
        ? GAME_CONSTANTS.BLEND_WALK_SPEED
        : GAME_CONSTANTS.WALK_SPEED;
      // Wading physics: water drag grows with depth (terrain below y=0),
      // down to 45% speed at MAX_WADE_DEPTH. Sprinting in surf is a slog.
      const depth = Math.max(0, -getTerrainHeight(this.px, this.pz));
      const wadeFactor = Math.max(0.45, 1 - depth * 0.62);
      // Crab locomotion: sideways scuttle fastest, backpedal slowest.
      const dirMult =
        (Math.abs(move.f) * (move.f < 0 ? GAME_CONSTANTS.BACKPEDAL_SPEED_MULTIPLIER : 1) +
          Math.abs(move.r) * GAME_CONSTANTS.STRAFE_SPEED_MULTIPLIER) /
        Math.max(1, Math.abs(move.f) + Math.abs(move.r));
      const analogFactor =
        this.touchMoveMagnitude > 0
          ? stickSpeedFactor(move.magnitude, GAME_CONSTANTS.BLEND_WALK_SPEED, GAME_CONSTANTS.WALK_SPEED)
          : 1;
      const speed =
        baseSpeed * classSpeedMultiplier(this.selfState.crabClass) *
        (this.isScoping ? 0.55 : 1) *
        analogFactor * dirMult * wadeFactor * (buffed ? GAME_CONSTANTS.SMOKE_SPEED_MULTIPLIER : 1) *
        (this.coconutAiming ? GAME_CONSTANTS.COCONUT_AIM_MOVE_MULTIPLIER : 1);
      // Footsteps: distance-based scuttle steps with surface sound + puffs.
      if (this.grounded) {
        this.footstepAcc += speed * dt;
        const stride = this.isSprinting ? 2.6 : 1.9;
        if (this.footstepAcc >= stride) {
          this.footstepAcc = 0;
          const gy = getTerrainHeight(this.px, this.pz);
          const surface = gy < 0.05 ? 'water' : gy > 2.6 ? 'grass' : 'sand';
          // Assassin: silent movement (no steps, no sand puffs).
          if (this.selfState.crabClass !== 'assassin') {
            this.sound.playFootstep(surface, this.isSprinting ? 1 : 0.7);
            if (surface === 'water') this.particles.spawnWaterSplash(this.px, 0.02, this.pz, 3);
            else if (surface === 'sand') this.particles.spawnSandPuff(this.px, gy, this.pz, 2, 0.55);
          }
        }
      }
      // Concussion veer: movement direction wobbles while rattled.
      const conc = this.currentConcussion(now);
      let moveX = move.x;
      let moveZ = move.z;
      if (conc > 0.01) {
        const veer =
          Math.sin((now - this.concussionStartedAt) / 1000 * 3.1) *
          0.42 * conc * (this.reducedMotion ? 0.3 : 1);
        const cosV = Math.cos(veer);
        const sinV = Math.sin(veer);
        moveX = move.x * cosV - move.z * sinV;
        moveZ = move.x * sinV + move.z * cosV;
      }
      this.px += moveX * speed * dt;
      this.pz += moveZ * speed * dt;

      const targetYaw = canAim
        ? Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw))
        : Math.atan2(move.x, move.z);
      let diff = targetYaw - this.pRotY;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.pRotY += diff * Math.min(1, dt * 13);
    } else if (canAim) {
      // Face down-range smoothly while aiming!
      const targetYaw = Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw));
      let diff = targetYaw - this.pRotY;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.pRotY += diff * Math.min(1, dt * 14);
      if (this.crouchCover) localState = 'cover';
    } else if (this.crouchCover) {
      localState = 'cover';
    }

    // Collisions & beach bounds
    const resolved = resolveWorldBoundsAndCollisions(
      this.px,
      this.pz,
      GAME_CONSTANTS.CRAB_BASE_RADIUS * this.playerScale
    );
    this.px = resolved.x;
    this.pz = resolved.z;

    // Vertical physics (gravity & landing)
    const groundY = getTerrainHeight(this.px, this.pz);
    if (!this.grounded || this.py > groundY + 0.01) {
      this.vy -= GAME_CONSTANTS.GRAVITY * dt;
      this.py += this.vy * dt;
      if (this.py <= groundY) {
        this.py = groundY;
        if (!this.grounded && this.vy < -3) {
          this.particles.spawnSandPuff(this.px, this.py, this.pz, 4, 0.75);
          this.crabs.get(this.playerId)?.triggerLandSquash(Math.min(1, -this.vy / 11));
          this.sound.playFootstep(getTerrainHeight(this.px, this.pz) < 0.05 ? 'water' : 'sand', 1);
        }
        this.vy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
        if (!isRolling) localState = 'jump';
      }
    } else {
      this.py = groundY;
    }

    // Apply immediately to local crab visual for zero-latency responsiveness
    const myCrab = this.crabs.get(this.playerId);
    if (myCrab) {
      myCrab.root.position.set(this.px, this.py, this.pz);
      myCrab.root.rotation.y = this.pRotY;
      const isBurrowedNow = this.selfState.burrowRemainingMs > 0;
      if (this.prevBurrowed && !isBurrowedNow) {
        // Sand fountain burst right as crab pops back out of the sand!
        this.sound.playSandScoop();
        this.particles.spawnSandPuff(this.px, this.py, this.pz, 10, 1.3);
      }
      this.prevBurrowed = isBurrowedNow;

      if (isBurrowedNow) {
        myCrab.state = 'burrowed';
      } else if (this.selfState.buryProgress > 0) {
        myCrab.state = 'bury_gun';
        if (now - this.lastSandScoopSfx > 290) {
          this.lastSandScoopSfx = now;
          this.sound.playSandScoop();
        }
      } else if (this.selfState.smokeProgress > 0) {
        myCrab.state = 'smoking';
      } else if (this.selfState.lootProgress > 0) {
        myCrab.state = 'loot_box';
        if (now - this.lastSandScoopSfx > 340) {
          this.lastSandScoopSfx = now;
          this.sound.playSandScoop();
        }
      } else if (myCrab.state !== 'knife_slash' && !(myCrab.state === 'dig' && localState === 'idle')) {
        myCrab.state = localState;
      }
    }

    // Send input state to server at 20Hz
    if (now - this.lastNetSend >= 50) {
      this.lastNetSend = now;
      this.network.send({
        type: 'input',
        x: Math.round(this.px * 100) / 100,
        y: Math.round(this.py * 100) / 100,
        z: Math.round(this.pz * 100) / 100,
        rotY: Math.round(this.pRotY * 100) / 100,
        state: localState,
      });
    }
  }

  private updateCamera(dt: number, timeSec: number, now: number): void {
    if (!this.joined) {
      // Sweeping golden-hour orbit over the expanded island on the Join Screen
      this.orbitAngle += dt * 0.1;
      const rad = 68;
      this.env.camera.position.set(
        Math.cos(this.orbitAngle) * rad,
        25 + Math.sin(this.orbitAngle * 2) * 3.0,
        Math.sin(this.orbitAngle) * rad
      );
      this.env.camera.lookAt(6, 2.8, 5);
      return;
    }

    if (this.cinematicActive) {
      // Keyframed swoop: volcano -> wide beach/NPC crowd -> dive to the
      // descending crab -> settle behind it for the handover. Reduced
      // motion starts at the wide shot and moves half as far.
      const t = this.cinematicT(now);
      const sx = this.cinematicSpawnX;
      const sz = this.cinematicSpawnZ;
      const gy = this.cinematicGroundY;
      const outX = sx === 0 && sz === 0 ? 0 : sx / Math.max(1, Math.hypot(sx, sz));
      const outZ = sx === 0 && sz === 0 ? 1 : sz / Math.max(1, Math.hypot(sx, sz));
      const keys: Array<{ t: number; pos: [number, number, number]; look: [number, number, number] }> =
        this.reducedMotion
          ? [
              { t: 0, pos: [sx + outX * 34, gy + 20, sz + outZ * 34], look: [sx, gy + 8, sz] },
              { t: 0.6, pos: [sx + outX * 18, gy + 11, sz + outZ * 18], look: [this.px, this.py + 1, this.pz] },
              { t: 1, pos: [sx + outX * 8.2, gy + 4.4, sz + outZ * 8.2], look: [sx, gy + 1.4, sz] },
            ]
          : [
              { t: 0, pos: [-58, 40, -28], look: [-108, 26, -62] }, // volcano
              { t: 0.3, pos: [52, 34, 58], look: [0, 3, 0] }, // beach + crowd
              { t: 0.58, pos: [sx + outX * 30, gy + 22, sz + outZ * 30], look: [this.px, this.py + 1, this.pz] },
              { t: 0.85, pos: [sx + outX * 14, gy + 8, sz + outZ * 14], look: [this.px, this.py + 1, this.pz] },
              { t: 1, pos: [sx + outX * 8.2, gy + 4.4, sz + outZ * 8.2], look: [sx, gy + 1.4, sz] },
            ];
      let a = keys[0];
      let b = keys[keys.length - 1];
      for (let i = 0; i < keys.length - 1; i++) {
        if (t >= keys[i].t && t <= keys[i + 1].t) {
          a = keys[i];
          b = keys[i + 1];
          break;
        }
      }
      const span = Math.max(0.0001, b.t - a.t);
      const raw = Math.max(0, Math.min(1, (t - a.t) / span));
      const e = raw * raw * (3 - 2 * raw);
      this.env.camera.position.set(
        a.pos[0] + (b.pos[0] - a.pos[0]) * e,
        a.pos[1] + (b.pos[1] - a.pos[1]) * e,
        a.pos[2] + (b.pos[2] - a.pos[2]) * e
      );
      this.env.camera.lookAt(
        a.look[0] + (b.look[0] - a.look[0]) * e,
        a.look[1] + (b.look[1] - a.look[1]) * e,
        a.look[2] + (b.look[2] - a.look[2]) * e
      );
      return;
    }

    // Call of Duty low-health dizzy sway & rhythmic heartbeat when injured!
    let dizzyIntensity = 0;
    if (this.selfState && this.selfState.alive && this.selfState.hp < this.selfState.maxHp) {
      const hpRatio = this.selfState.hp / this.selfState.maxHp;
      if (hpRatio <= 0.65) {
        dizzyIntensity = Math.min(1, (0.65 - hpRatio) / 0.55);
        const beatInterval = 960 - dizzyIntensity * 320;
        if (now - this.lastHeartbeatAt >= beatInterval) {
          this.lastHeartbeatAt = now;
          this.sound.playHeartbeat(0.4 + dizzyIntensity * 0.6);
        }
      }
    }

    // Smooth ADS right-click zoom blend
    const targetAim = this.isAiming && this.selfState?.alive && !this.isActionLocked() ? 1 : 0;
    this.aimFactor += (targetAim - this.aimFactor) * Math.min(1, dt * 13);

    // Smooth recoil & FOV spring recovery + ADS zoom (56° -> 36°) + sprint/dizzy FOV
    const recoilDecay = Math.max(0, 1 - dt * 8.5);
    this.recoilPitch *= recoilDecay;
    this.recoilYaw *= recoilDecay;
    this.recoilFov *= Math.max(0, 1 - dt * 10);
    this.camShake = Math.max(0, this.camShake - dt * 1.8);

    // Coconut concussion: decaying sway/roll/FOV breathing over 5s.
    const concussion = this.selfState?.alive ? this.currentConcussion(now) : 0;
    if (Math.abs(concussion - this.concussionMuffleApplied) > 0.08 || (concussion === 0 && this.concussionMuffleApplied > 0)) {
      this.concussionMuffleApplied = concussion;
      this.sound.setConcussionMuffle(concussion);
    }
    const concElapsed = (now - this.concussionStartedAt) / 1000;
    const motionScale = this.reducedMotion ? 0.25 : 1;
    const concYaw = Math.sin(concElapsed * 2.6) * 0.085 * concussion * motionScale;
    const concPitch = Math.cos(concElapsed * 3.4) * 0.05 * concussion * motionScale;
    const concFov = Math.sin(concElapsed * 4.2) * 3.2 * concussion * motionScale;
    const dizzyFov = dizzyIntensity * Math.sin(timeSec * 3.8) * 2.4 + concFov;
    this.sprintFovBlend +=
      ((this.isSprinting ? 1 : 0) - this.sprintFovBlend) * Math.min(1, dt * 6);
    const sprintFov = this.sprintFovBlend * GAME_CONSTANTS.SPRINT_FOV_KICK_DEG;
    // Cigarette focus: slightly deeper ADS zoom while buffed.
    // Scout scope: Battlefield-style magnification to ~12° FOV.
    const aimZoomFov = this.isScoping
      ? -(56 - GAME_CONSTANTS.SNIPER_SCOPE_FOV) * this.aimFactor
      : -(20.0 + (this.smokeBuffed ? GAME_CONSTANTS.SMOKE_FOCUS_ADS_FOV_BONUS : 0)) * this.aimFactor;
    const targetFov = 56 + aimZoomFov + this.recoilFov + dizzyFov + sprintFov;
    if (Math.abs(this.env.camera.fov - targetFov) > 0.05) {
      this.env.camera.fov += (targetFov - this.env.camera.fov) * Math.min(1, dt * 14);
      this.env.camera.updateProjectionMatrix();
    }

    const dizzyYaw = dizzyIntensity * Math.sin(timeSec * 2.3) * 0.045;
    const dizzyPitch = dizzyIntensity * Math.cos(timeSec * 2.9) * 0.025;

    // Death cam: ease toward sky-gazing while dead, back on respawn.
    // Mouse look is ignored for pitch during death (camPitch itself is
    // untouched, so respawn restores the player's own view direction).
    const dead = !!this.selfState && !this.selfState.alive;
    const deathTarget = dead ? 1 : 0;
    const deathRate = dead ? 1.1 : 3.2; // slow tilt up, snappy return
    this.deathCamT += (deathTarget - this.deathCamT) * Math.min(1, dt * deathRate);
    if (Math.abs(deathTarget - this.deathCamT) < 0.001) this.deathCamT = deathTarget;
    const deathEase = this.deathCamT * this.deathCamT * (3 - 2 * this.deathCamT);

    // Scope breath sway (hold Shift while scoped to steady it).
    const breathHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const swayAmp = this.isScoping && !this.reducedMotion
      ? (breathHeld ? 0.0006 : this.crouchCover ? 0.0016 : 0.0032) * this.aimFactor
      : 0;
    const swayYaw = Math.sin(timeSec * 1.35) * swayAmp;
    const swayPitch = Math.cos(timeSec * 1.05) * swayAmp * 0.8;
    const effectiveYaw = this.camYaw + this.recoilYaw + dizzyYaw + concYaw + swayYaw;
    const alivePitch = clamp(this.camPitch - this.recoilPitch + dizzyPitch + concPitch + swayPitch, -1.26, 1.26);
    // -1.08 rad pitch = looking up into the sky (see lookDirY below).
    const effectivePitch = alivePitch + (-1.08 - alivePitch) * deathEase;

    // True 3D spherical look vector so you can smoothly aim all the way up into the sky or down at the sand!
    const cosPitch = Math.cos(effectivePitch);
    const lookDirX = -Math.sin(effectiveYaw) * cosPitch;
    const lookDirY = -Math.sin(effectivePitch); // positive when looking up into the sky!
    const lookDirZ = -Math.cos(effectiveYaw) * cosPitch;

    const rightX = Math.cos(effectiveYaw);
    const rightZ = -Math.sin(effectiveYaw);
    const shoulderOffset = (this.isScoping ? 0.25 : 1.05) * this.aimFactor;

    const baseDist = (this.crouchCover ? 7.0 : 8.2) + (this.coconutAiming ? 2.4 : 0); // pull back to see the target
    let dist = (baseDist - this.aimFactor * (this.isScoping ? 6.4 : 3.3)) * (1 - deathEase * 0.45);
    // When looking steep upward into the sky, pull camera slightly closer to keep sand clearance crisp
    if (effectivePitch < -0.15) {
      const skyT = Math.min(1, (-effectivePitch - 0.15) / 1.05);
      dist *= 1 - skyT * 0.42;
    }

    const pivotX = this.px + rightX * shoulderOffset;
    const pivotY =
      this.py + ((this.crouchCover ? 0.8 : 1.25) * (1 - deathEase) + 0.35 * deathEase) * this.playerScale;
    const pivotZ = this.pz + rightZ * shoulderOffset;

    const shakeX = (Math.random() - 0.5) * this.camShake;
    const shakeY = (Math.random() - 0.5) * this.camShake;

    const desiredX = pivotX - lookDirX * dist + shakeX;
    const desiredZ = pivotZ - lookDirZ * dist;
    const minGroundY = getTerrainHeight(desiredX, desiredZ) + 0.55;
    const desiredY = Math.max(minGroundY, pivotY - lookDirY * dist) + shakeY;

    const smooth = Math.min(1, dt * 20);
    this.env.camera.position.x += (desiredX - this.env.camera.position.x) * smooth;
    this.env.camera.position.y += (desiredY - this.env.camera.position.y) * smooth;
    this.env.camera.position.z += (desiredZ - this.env.camera.position.z) * smooth;

    // Aim straight along the true 3D look vector from the camera so sky aiming & crosshair align 100%!
    const targetX = this.env.camera.position.x + lookDirX * 30;
    const targetY = this.env.camera.position.y + lookDirY * 30;
    const targetZ = this.env.camera.position.z + lookDirZ * 30;
    this.env.camera.lookAt(targetX, targetY, targetZ);

    // Subtle disoriented screen roll tilt when low HP (Call of Duty dizzy
    // effect!) plus the stronger concussion roll after a close blast.
    if (dizzyIntensity > 0.01) {
      this.env.camera.rotation.z += Math.sin(timeSec * 2.1) * 0.055 * dizzyIntensity;
    }
    if (concussion > 0.01) {
      this.env.camera.rotation.z +=
        Math.sin(concElapsed * 2.2) * 0.16 * concussion * motionScale;
    }
    // Dodge-roll camera tilt, signed by roll direction vs camera right.
    if (now < this.rollEndTime && !this.reducedMotion) {
      const rollProgress = 1 - (this.rollEndTime - now) / GAME_CONSTANTS.ROLL_DURATION_MS;
      const lateral = this.rollDirX * rightX + this.rollDirZ * rightZ;
      this.env.camera.rotation.z +=
        Math.sin(Math.max(0, Math.min(1, rollProgress)) * Math.PI) * 0.2 * (lateral >= 0 ? 1 : -1);
    }
  }

  /** Context label for the touch INTERACT button (E-key priority). */
  private touchInteractContext(): { label: string; enabled: boolean; progress: number } {
    const self = this.selfState;
    if (!this.joined || !self?.alive || this.cinematicActive) {
      return { label: 'HIDE GUN', enabled: false, progress: 0 };
    }
    const progress = Math.max(self.buryProgress, self.lootProgress, self.smokeProgress, self.supplyProgress);
    if (this.isNearShotgun()) return { label: 'GRAB SHOTGUN', enabled: true, progress };
    if (this.isNearCoconut()) {
      return {
        label: (self.coconuts ?? 0) >= 1 ? '🥥 CARRYING' : 'GRAB 🥥',
        enabled: true,
        progress,
      };
    }
    if (this.nearGoldenToilet()) return { label: 'SIT 👑', enabled: true, progress };
    if (this.isNearSupplyDrop()) return { label: 'HOLD · UNPACK 📦', enabled: true, progress };
    if (this.findNearestCigPack()) return { label: 'HOLD · SMOKE', enabled: true, progress };
    if (this.findNearestAmmoBox()) return { label: 'HOLD · LOOT', enabled: true, progress };
    if (self.weapon !== 'hidden' && self.weapon !== 'knife') {
      return { label: 'HOLD · HIDE GUN', enabled: true, progress };
    }
    return { label: 'BLEND IN', enabled: false, progress };
  }

  private emitHud(): void {
    const now = performance.now();
    const rollRemaining = Math.max(0, this.rollCooldownEnd - now);
    const rollReadyRatio = 1 - Math.min(1, rollRemaining / GAME_CONSTANTS.ROLL_COOLDOWN_MS);

    const touchInteract = this.touchInteractContext();
    this.callbacks.onHudUpdate({
      connected: this.connected,
      joined: this.joined,
      pointerLocked: this.pointerLocked,
      onlinePlayers: this.onlinePlayers,
      npcCount: this.npcCount,
      self: this.selfState,
      leaderboard: this.leaderboard,
      rollReadyRatio,
      killedByBanner: this.killedByBanner,
      killedByName: this.killedByName,
      killedByWeapon: this.killedByWeapon,
      nearAmmoBox: this.findNearestAmmoBox() !== null,
      nearShotgun: this.isNearShotgun(),
      nearCoconut: this.isNearCoconut(),
      nearCigPack: this.findNearestCigPack() !== null,
      round: this.roundState,
      mutatorName: MUTATORS.find((m) => m.id === this.roundState?.mutator)?.name ?? '',
      mutatorDesc: MUTATORS.find((m) => m.id === this.roundState?.mutator)?.desc ?? '',
      crouchedInCover: this.crouchCover,
      isAiming: this.isAiming,
      isScoping: this.isScoping && this.aimFactor > 0.55,
      nearSupplyDrop: this.isNearSupplyDrop(),
      staminaRatio: this.stamina / GAME_CONSTANTS.STAMINA_MAX,
      isSprinting: this.isSprinting,
      concussionIntensity: this.currentConcussion(now),
      concussionRemainingMs:
        this.concussionPeak > 0
          ? Math.max(0, GAME_CONSTANTS.CONCUSSION_MS - (now - this.concussionStartedAt))
          : 0,
      coconutAiming: this.coconutAiming,
      coconutCookRemainingMs: this.coconutCookRemainingMs(now),
      eatingFood: this.nearbyFood,
      cinematicActive: this.cinematicActive,
      cinematicTitle: this.cinematicActive && this.cinematicT(now) >= 0.12 && this.cinematicT(now) < 0.62,
      touchInteractLabel: touchInteract.label,
      touchInteractEnabled: touchInteract.enabled,
      touchInteractProgress: touchInteract.progress,
      voice: this.voice.state,
      voiceSpeakingIds: this.voiceSpeakingIds,
    });
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    let dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    // Hitstop: brief client timescale dip on your kill (server unaffected).
    if (now < this.hitstopUntil) dt *= 0.12;
    const timeSec = now / 1000;

    // Touch FIRE held: repeat at weapon cooldown (only with ammo, so
    // an empty chamber does not spam dry-clicks/feed reminders).
    if (
      (this.touchFireHeld || this.mouseFireHeld) &&
      this.selfState?.alive &&
      !this.coconutAiming &&
      (this.selfState.shotgunAmmo > 0 || this.selfState.ammo > 0)
    ) {
      this.performPrimaryAttack();
    }
    this.updateLocalPlayer(dt, now);
    this.updateCamera(dt, timeSec, now);
    if (this.coconutAiming) this.updateCoconutTrajectory(now);

    // Update sky, ocean waves, clouds, ambient seagulls, palm breeze, pirate flag & rustling cover bushes
    this.env.update(timeSec, dt);
    const volcanoIntensity =
      this.volcanoState.phase === 'erupting'
        ? Math.max(0.55, this.volcanoState.phaseRatio)
        : this.volcanoState.phase === 'warning'
          ? 0.25 + this.volcanoState.phaseRatio * 0.75
          : 0;
    this.island.update(timeSec, this.joined ? this.px : undefined, this.joined ? this.pz : undefined, volcanoIntensity, this.volcanoState.phase);
    this.updateVolcanoVisuals(now, timeSec);

    // Update diving predator seagulls & compute directional screen-border warning if one targets us!
    let threatGull: PredatorSeagullVisual | null = null;
    for (const gull of this.predatorSeagulls.values()) {
      gull.update(dt, timeSec);
      if (
        this.joined &&
        this.selfState?.alive &&
        gull.phase === 'dive' &&
        gull.targetId === this.playerId
      ) {
        threatGull = gull;
      }
    }

    for (const parrot of this.parrots.values()) {
      parrot.update(dt, timeSec);
    }

    for (const animal of this.animals.values()) {
      animal.update(dt, timeSec);
    }

    if (threatGull) {
      const dx = threatGull.root.position.x - this.px;
      const dz = threatGull.root.position.z - this.pz;
      const fwdX = -Math.sin(this.camYaw);
      const fwdZ = -Math.cos(this.camYaw);
      const rightX = Math.cos(this.camYaw);
      const rightZ = -Math.sin(this.camYaw);
      const dotFwd = dx * fwdX + dz * fwdZ;
      const dotRight = dx * rightX + dz * rightZ;
      const screenAngle = Math.atan2(dotRight, dotFwd); // 0 = top edge, +PI/2 = right, -PI/2 = left, PI = bottom
      this.callbacks.onSeagullThreat(
        true,
        screenAngle,
        (this.selfState?.burrowRemainingMs ?? 0) > 0,
        // QTE timing estimated from snapshot gull height (no protocol
        // change); PC ignores the extra argument.
        seagullQteFromHeight(threatGull.targetY, this.py)
      );
    } else {
      this.callbacks.onSeagullThreat(false, 0, false, null);
    }

    if (this.coconutVisual) {
      const pulse = 0.92 + Math.sin(timeSec * 4.6) * 0.1;
      this.coconutVisual.ring.scale.setScalar(pulse);
      this.coconutVisual.group.rotation.y = timeSec * 1.4;
    }

    // Pulse ammo box rings & spin the special island Shotgun pickup!
    for (const entry of this.ammoBoxVisuals.values()) {
      const pulse = 0.94 + Math.sin(timeSec * 3.0) * 0.08;
      entry.ring.scale.setScalar(pulse);
    }
    if (this.shotgunVisual) {
      this.shotgunVisual.weaponPivot.rotation.y = timeSec * 1.85;
      this.shotgunVisual.weaponPivot.position.y = 1.08 + Math.sin(timeSec * 2.8) * 0.16;
      const pulse = 0.92 + Math.sin(timeSec * 4.2) * 0.1;
      this.shotgunVisual.ring.scale.setScalar(pulse);
    }

    // Update all crabs & emit occasional ambient sand/water particles
    const emitParticlesNow = now - this.lastParticleTick > 180;
    if (emitParticlesNow) this.lastParticleTick = now;

    const camX = this.env.camera.position.x;
    const camZ = this.env.camera.position.z;
    for (const [id, crab] of this.crabs) {
      const isLocal = id === this.playerId;
      const gx = crab.root.position.x;
      const gz = crab.root.position.z;
      // Distance LOD with hysteresis (far >42, near again <38) so crabs on
      // the boundary do not flicker detail parts on/off.
      const dx = gx - camX;
      const dz = gz - camZ;
      const distSq = dx * dx + dz * dz;
      if (!isLocal) {
        // Mobile quality tier pulls detail LOD in from 42u to 30u.
        const lodFar = this.touchMode ? 30 : 42;
        const lodNear = this.touchMode ? 26 : 38;
        if (!crab.lodFar && distSq > lodFar * lodFar) crab.setLodFar(true);
        else if (crab.lodFar && distSq < lodNear * lodNear) crab.setLodFar(false);
      }
      const groundY = getTerrainHeight(gx, gz);
      crab.update(dt, timeSec, groundY, isLocal);

      if (emitParticlesNow) {
        if (crab.state === 'smoking') {
          // Smoke curls up from the mouth/claw while channeling.
          const fwdX = Math.sin(crab.root.rotation.y);
          const fwdZ = Math.cos(crab.root.rotation.y);
          this.particles.spawnSmokePuff(
            gx + fwdX * 0.55 * crab.scale,
            crab.root.position.y + 1.0 * crab.scale,
            gz + fwdZ * 0.55 * crab.scale,
            2
          );
        } else if (crab.smokeBuffed && Math.random() < 0.4) {
          // Occasional lazy puff from the lit cigarette during the buff.
          this.particles.spawnSmokePuff(gx, crab.root.position.y + 0.95 * crab.scale, gz, 1);
        }
        if (crab.isGolden) {
          this.particles.spawnSparkle(gx, crab.root.position.y, gz);
          this.particles.spawnSparkle(gx, crab.root.position.y, gz);
          // Sparkle audio rises in pitch/volume as you close in.
          const gd = Math.sqrt(distSq);
          if (gd < 42 && now - this.lastGoldenSparkleAt > 260) {
            this.lastGoldenSparkleAt = now;
            this.sound.playGoldenSparkle(1 - gd / 42);
          }
        }
        if (crab.isDevil) {
          this.particles.spawnEmber(gx, crab.root.position.y, gz);
          this.particles.spawnEmber(gx, crab.root.position.y, gz);
        }
        if (crab.coconutCooking) {
          // Fuse sparks from the lit coconut in the claw.
          this.particles.spawnEmber(gx, crab.root.position.y + 0.6, gz);
        }
        if (crab.state === 'bury_gun') {
          this.particles.spawnSandPuff(gx, groundY, gz, 2, 0.85);
        } else if (isLocal && this.isSprinting) {
          this.particles.spawnSandPuff(gx, groundY, gz, 1, 0.72);
        } else if (crab.state === 'dig' && Math.random() < 0.35) {
          this.particles.spawnSandPuff(gx, groundY, gz, 1, 0.65);
        } else if (crab.state === 'roll') {
          this.particles.spawnSandPuff(gx, groundY, gz, 2, 0.7);
        } else if (crab.state === 'panic' && Math.random() < 0.45) {
          this.particles.spawnSandPuff(gx, groundY, gz, 1, 0.65);
        } else if (groundY < 0.05 && (crab.state === 'walk' || crab.state === 'wade' || crab.state === 'panic')) {
          // Wading: splashes + expanding ripples, denser the deeper it is.
          if (Math.random() < 0.55) this.particles.spawnWaterSplash(gx, 0.02, gz, 2);
          if (Math.random() < 0.4) this.particles.spawnWaterRipple(gx, gz);
        }
        // Bleeding: low-HP crabs drip and leave fading blood pools. Driven
        // purely by snapshot HP, so every client sees the same trails.
        // Distance-gated to keep decal counts bounded on a crowded beach.
        if (
          crab.hp > 0 &&
          crab.hp < GAME_CONSTANTS.BLEED_HP_THRESHOLD &&
          crab.state !== 'dead' &&
          crab.state !== 'burrowed' &&
          distSq < 55 * 55
        ) {
          const severity = 1 - crab.hp / GAME_CONSTANTS.BLEED_HP_THRESHOLD;
          if (Math.random() < 0.35 + severity * 0.45) {
            this.particles.spawnBloodDrip(gx, crab.root.position.y, gz);
          }
          if (groundY > -0.12 && Math.random() < 0.1 + severity * 0.16) {
            this.particles.spawnBloodPool(gx, gz);
          }
        }
      }
    }

    for (let i = this.krakenVisuals.length - 1; i >= 0; i--) {
      const kraken = this.krakenVisuals[i];
      if (kraken.update(dt, timeSec)) {
        this.env.scene.remove(kraken.group);
        kraken.dispose();
        this.krakenVisuals.splice(i, 1);
        if (this.pendingKraken === kraken) this.pendingKraken = null;
      }
    }

    // Crab Rave FX: colored pooled-light pulses + confetti over the
    // dancing beach while the server says the party is on.
    if (this.memeState.raveEndsInMs > 0 && now - this.lastRaveFxAt > 240) {
      this.lastRaveFxAt = now;
      const RAVE_COLORS = [0xff2e88, 0x22d3ee, 0xa3e635, 0xfacc15, 0x8b5cf6, 0xfb7185];
      const color = RAVE_COLORS[this.raveFxColorIdx++ % RAVE_COLORS.length];
      const wreck = getWorldLayout().shipwreck;
      this.particles.spawnRaveFlash(wreck.x, wreck.y, wreck.z, color);
      // Confetti over a random dancing crab.
      const crabList = Array.from(this.crabs.values());
      if (crabList.length > 0) {
        const c = crabList[Math.floor(Math.random() * crabList.length)];
        this.particles.spawnConfetti(c.root.position.x, c.root.position.y, c.root.position.z, 14);
        if (Math.random() < 0.6) {
          this.particles.spawnRaveFlash(c.root.position.x, c.root.position.y, c.root.position.z, color);
        }
      }
    }

    this.particles.update(dt);
    this.env.renderer.render(this.env.scene, this.env.camera);

    // Smoothly keep stamina bar & roll cooldown UI updated at 60fps
    if (this.joined && (this.cinematicActive || this.coconutAiming || this.isSprinting || this.stamina < GAME_CONSTANTS.STAMINA_MAX || now < this.rollCooldownEnd + 60 || this.currentConcussion(now) > 0)) {
      this.emitHud();
    }
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.voice.dispose();
    this.network.dispose();
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
