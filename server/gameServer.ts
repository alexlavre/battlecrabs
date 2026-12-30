import type { WebSocket } from 'ws';
import { CRAB_CLASSES, GAME_CONSTANTS, HATS, MUTATORS, SHELL_COLORS, TAUNTS, applyArmor, classAmmoBoxClips, classCooldownMs, classInitialClips, classMagSize, classReloadMs, classSpeedMultiplier, coconutDamage, coconutLandedFuseMs, crabClassIndex, sanitizeCrabClass, volcanoDamage, pickCrabLine, solveTargetedThrow, throwOriginVelocity } from '../shared/constants.js';
import type { CrabClassId, MutatorId } from '../shared/constants.js';
import { ANIMAL_NAMES, crabStateIndex, weaponStateIndex } from '../shared/protocol.js';
import type {
  AmmoBoxWire,
  AnimalKind,
  AnimalWire,
  CigarettePackWire,
  ClientMessage,
  CrabActionState,
  CrabWire,
  GameEffectEvent,
  HitZone,
  LeaderboardEntry,
  LeaderboardWire,
  ParrotWire,
  ProjectileWire,
  RosterWire,
  SeagullWire,
  SmokeCloudWire,
  VolcanoWire,
  SelfPlayerState,
  VoiceIceCandidate,
  VoiceIceServer,
  ServerMessage,
  ShotgunPickupSnapshot,
  SupplyDropSnapshot,
  WeaponVisualState,
} from '../shared/protocol.js';
import {
  findSafeBeachSpawn,
  getCoverTypeAt,
  getTerrainHeight,
  getWorldLayout,
  resolveWorldBoundsAndCollisions,
  VOLCANO_ISLAND,
} from '../shared/worldData.js';
import { NpcManager } from './npcManager.js';
import { ParrotManager } from './parrotManager.js';
import { ANIMAL_DEFS, WildlifeManager } from './wildlifeManager.js';

interface PlayerEntity {
  id: string;
  ws: WebSocket;
  name: string;
  joined: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  lastDamagedAt: number;
  respawnAt: number;

  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;

  state: CrabActionState;
  weapon: WeaponVisualState;
  ammo: number;
  maxAmmo: number;
  clips: number;
  reloadStartAt: number | null;
  shotgunAmmo: number;
  // Classes + armor + supply drop.
  crabClass: CrabClassId;
  armor: number;
  supplyStartAt: number | null;
  m16Bloom: number;

  lastShotAt: number;
  lastKnifeAt: number;
  knifeVisibleUntil: number;
  emptyPistolHideAt: number;

  buryStartAt: number | null;
  lootStartAt: number | null;
  lootBoxId: string | null;
  // Easter-egg cigarette channel + buff (server-authoritative timing).
  smokeStartAt: number | null;
  smokePackId: string | null;
  smokeBuffUntil: number;
  lastInputAt: number;
  burrowUntil: number;
  burrowCooldownUntil: number;
  buryAnchorX: number;
  buryAnchorZ: number;

  emoteUntil: number;
  emoteType: 'talk' | 'dig' | null;
  chatText?: string;
  chatUntil: number;

  playerKills: number;
  npcKills: number;
  score: number;
  scoreReachedAt: number;

  // Arcade mega-pass state
  shellIdx: number;
  hatIdx: number;
  smokeBombs: number;
  coconuts: number;
  coconutCookStartedAt: number | null; // [H] held: fuse lit, 3s to release
  lastThrowAt: number;
  lastTauntAt: number;
  streak: number;
  streakExpiresAt: number;
  streakPausedRemainingMs: number; // chain window paused while dead (8s respawn)
  rollStartedAt: number; // server-observed dodge-roll start (seagull timing)
  lastAcceptedRollAt: number; // anti-spam: accepted roll starts are cooldown-spaced
  headshotStreak: number;
  karma: number; // animal kills (parrots/seagulls) this life; 2 = THE DEVIL
  isDevil: boolean;
  waterSince: number | null; // kraken easter egg: continuous time in water
  krakenThresholdMs: number; // rolled in [2s,5s] on each water entry
  krakenCooldownUntil: number;
  lastKrakenBubbleAt: number;
  // Movement speed inferred from position deltas (path distance over a
  // rolling 600ms window), for regen tiers.
  prevX: number;
  prevZ: number;
  moveSpeed: number;
  speedSamples: { t: number; d: number }[];

  // Last leaderboard version this client received; leaderboard is only
  // re-sent when it changes (it was ~90B x 20Hz x every client before).
  // Cinematic join: spawn protection + drop window (initial join only).
  spawnProtectionUntil: number;
  // Meme egg pack state.
  konamiShades: boolean; // pixel sunglasses until death
  konamiUsedRound: number; // round number Konami was last redeemed
  respects: number; // [F] respects paid this round
  saluteUntil: number;
  danceUntil: number; // taunt-dance during Crab Rave
  sitUntil: number; // golden toilet sit
  toiletPending: boolean; // claimed the throne, flush not yet paid
  cinematicUntil: number;
  cinematicAnchorX: number;
  cinematicAnchorZ: number;
  // Proximity voice: speaking indicator expiry + signaling rate windows.
  // Audio is peer-to-peer; the server only relays WebRTC signaling.
  voiceSpeakingUntil: number;
  voiceSignalTimes: number[];
  voiceSdpTimes: number[];
  voiceStateTimes: number[];
  sentLeaderboardVersion: number;
  sentRosterVersion: number;
}

interface PredatorSeagull {
  id: string;
  targetId: string;
  targetIsPlayer: boolean;
  phase: 'dive' | 'escape';
  phaseStartedAt: number;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  exitX: number;
  exitY: number;
  exitZ: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  pitch: number;
}

interface AmmoBoxEntity {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

interface CigarettePackEntity {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  availableAt: number; // consumed packs respawn after SMOKE_PACK_RESPAWN_MS
}

interface ShotgunPickupEntity {
  id: string;
  x: number;
  y: number;
  z: number;
}

interface ProjectileEntity {
  id: string;
  kind: 'smoke' | 'coconut';
  ownerId: string;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  landedAt: number | null;
  cookStartedAt: number | null; // coconut: when [H] was pressed (landed fuse)
  landedFuseMs: number; // coconut: fuse once landed (cook time left, clamped)
}

type ProjectileTarget =
  | { type: 'player'; entity: PlayerEntity }
  | { type: 'npc'; id: string }
  | { type: 'animal'; kind: 'parrot' | 'seagull' | AnimalKind; id: string };

interface SmokeCloudEntity {
  id: string;
  x: number; y: number; z: number;
  radius: number;
  until: number;
}

function envMs(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Daily mutator: deterministic from the UTC date so everyone agrees. */
function dailyMutator(): MutatorId {
  const env = process.env.MUTATOR;
  if (env && MUTATORS.some((m) => m.id === env)) return env as MutatorId;
  const d = new Date();
  const key = d.getUTCFullYear() * 372 + (d.getUTCMonth() + 1) * 31 + d.getUTCDate();
  return MUTATORS[key % MUTATORS.length].id;
}

function randomCrabId(): string {
  return 'c_' + Math.random().toString(36).slice(2, 10);
}

function randomScale(): number {
  return (
    GAME_CONSTANTS.CRAB_MIN_SCALE +
    Math.random() * (GAME_CONSTANTS.CRAB_MAX_SCALE - GAME_CONSTANTS.CRAB_MIN_SCALE)
  );
}

function sanitizeName(raw: string): string {
  const cleaned = raw.replace(/[^\w\s-]/g, '').trim().slice(0, 16);
  return cleaned || 'Crab_' + Math.floor(100 + Math.random() * 900);
}

function clampIdx(v: unknown, len: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0;
  return Math.max(0, Math.min(len - 1, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Seagull strike damage: full HP -> left at SEAGULL_HP_REMAINING_PERCENT
 * of max (100 -> 10); anything below full HP -> lethal.
 */
export function seagullStrikeDamage(hp: number, maxHp: number, armor = 0): number {
  // Armor absorbs the strike like any other damage: full HP + 50 armor
  // is left at 60 HP (90 damage, 50 soaked); wounded but armored is
  // left at 10 HP instead of dying. Unarmored rules unchanged.
  const remaining = (maxHp * GAME_CONSTANTS.SEAGULL_HP_REMAINING_PERCENT) / 100;
  if (hp >= maxHp) {
    return Math.max(0, Math.round(hp - remaining));
  }
  if (armor > 0) {
    return Math.max(0, Math.round(armor + hp - remaining));
  }
  return Math.ceil(hp);
}

/**
 * Seagull escape by dodge-roll: only a roll STARTED within
 * SEAGULL_ROLL_DODGE_WINDOW_MS before impact dodges the homing strike.
 * Rolling earlier (even if still mid-roll at impact) does not save you.
 */
export function seagullRollDodges(rollStartedAt: number, impactAt: number): boolean {
  return (
    rollStartedAt > 0 &&
    impactAt - rollStartedAt >= 0 &&
    impactAt - rollStartedAt <= GAME_CONSTANTS.SEAGULL_ROLL_DODGE_WINDOW_MS
  );
}

/** Kraken reaction threshold, re-rolled on every entry into the water. */
export function rollKrakenThresholdMs(random: () => number = Math.random): number {
  return (
    GAME_CONSTANTS.KRAKEN_WATER_MIN_MS +
    random() * (GAME_CONSTANTS.KRAKEN_WATER_MAX_MS - GAME_CONSTANTS.KRAKEN_WATER_MIN_MS)
  );
}

/**
 * Movement-aware HP regen tiers: sprinting much slower (even through
 * cover), cover fastest when not sprinting, otherwise not running
 * (stationary or walking) fast. Speed is server-inferred.
 */
export function regenProfile(
  moveSpeed: number,
  inCover: boolean
): { delayMs: number; hpPerSec: number } {
  if (moveSpeed > GAME_CONSTANTS.REGEN_SPRINT_SPEED_THRESHOLD) {
    return {
      delayMs: GAME_CONSTANTS.REGEN_SPRINT_DELAY_MS,
      hpPerSec: GAME_CONSTANTS.REGEN_SPRINT_HP_PER_SEC,
    };
  }
  if (inCover) {
    return {
      delayMs: GAME_CONSTANTS.REGEN_COVER_DELAY_MS,
      hpPerSec: GAME_CONSTANTS.REGEN_COVER_HP_PER_SEC,
    };
  }
  return {
    delayMs: GAME_CONSTANTS.REGEN_DELAY_MS,
    hpPerSec: GAME_CONSTANTS.REGEN_HP_PER_SEC,
  };
}

export class GameServer {
  private npcManager: NpcManager;
  private parrotManager: ParrotManager;
  private wildlifeManager: WildlifeManager;
  private clients: Map<WebSocket, PlayerEntity> = new Map();
  private playersById: Map<string, PlayerEntity> = new Map();
  private seagulls: PredatorSeagull[] = [];
  private ammoBoxes: AmmoBoxEntity[] = [];
  private nextAmmoBoxSpawnAt = Date.now() + 9000;
  private shotgunPickup: ShotgunPickupEntity | null = null;
  private cigarettePacks: CigarettePackEntity[] = getWorldLayout().cigarettePacks.map((pk) => ({
    id: pk.id,
    x: pk.x,
    y: pk.y,
    z: pk.z,
    rotY: pk.rotation,
    availableAt: 0,
  }));
  private nextShotgunSpawnAt = 0;
  private nextSeagullAt = Date.now() + 7000;
  private pendingEvents: GameEffectEvent[] = [];
  private leaderboardVersion = 0;
  private lastLeaderboardJson = '';
  private rosterVersion = 0;
  private lastRosterJson = '';
  // Arcade mega-pass state
  private mutator: MutatorId = dailyMutator();
  private mutatorLocked = !!process.env.MUTATOR;
  private roundPhase: 'playing' | 'intermission' = 'playing';
  private roundNumber = 1;
  private roundEndsAt = Date.now() + envMs('ROUND_MS', GAME_CONSTANTS.ROUND_MS);
  private kingId: string | null = null;
  private projectiles: ProjectileEntity[] = [];
  private smokeClouds: SmokeCloudEntity[] = [];
  private coconutPickup: ShotgunPickupEntity | null = null;
  private nextCoconutSpawnAt = 0;
  private pendingKraken: { playerId: string; strikeAt: number; x: number; z: number } | null = null;
  private lastKrakenAt = 0;
  private finalMinuteAnnouncedRound = 0;
  // Supply drop: once per round (see updateSupplyDrop).
  private supplyDrop: {
    x: number; y: number; z: number; groundY: number;
    state: 'falling' | 'landed' | 'claimed';
    spawnedAt: number; claimerId: string | null; claimerName: string;
  } | null = null;
  private supplyDropAt = 0; // scheduled spawn time this round
  private supplyDroppedRound = 0;
  private goldenNpcId: string | null = null;
  private goldenUntil = 0;
  private nextGoldenAt = Date.now() + envMs('GOLDEN_INTERVAL_MS', 90000);
  // Volcano island event state (see updateVolcano).
  private volcanoPhase: 'idle' | 'warning' | 'erupting' = 'idle';
  private volcanoPhaseEndsAt = 0;
  private volcanoEruptionStartedAt = 0;
  private nextVolcanoAt =
    Date.now() +
    (envMs('VOLCANO_FIRST_MS', 0) ||
      GAME_CONSTANTS.VOLCANO_FIRST_MIN_MS +
        Math.random() *
          (GAME_CONSTANTS.VOLCANO_FIRST_MAX_MS - GAME_CONSTANTS.VOLCANO_FIRST_MIN_MS));
  // Meme egg pack state.
  private corpses: Array<{
    id: string; x: number; y: number; z: number;
    until: number; respectedBy: Set<string>;
  }> = [];
  private raveUntil = 0;
  private raveCooldownUntil = 0;
  private toiletClaimed = false; // once per round, globally
  private volcanoRocks: Array<{
    id: string;
    x: number; y: number; z: number;
    vx: number; vy: number; vz: number;
    targetX: number; targetY: number; targetZ: number;
    launchedAt: number;
    impactAt: number;
  }> = [];
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private lastTickTime = Date.now();

  constructor() {
    this.npcManager = new NpcManager(GAME_CONSTANTS.NPC_COUNT);
    this.parrotManager = new ParrotManager(GAME_CONSTANTS.PARROT_COUNT);
    this.wildlifeManager = new WildlifeManager();
    this.initAmmoBoxes();
    this.spawnShotgunPickup();
    this.spawnCoconutPickup();
    this.scheduleSupplyDrop(Date.now());
    this.warmUpShotPaths();
    this.startLoop();
  }

  /**
   * First-shot lag fix (server side): the first real shot used to pay
   * V8 JIT compilation for castProjectileRay's zoneHit closure, the
   * collider/terrain scans, NPC panic and shot-event serialization
   * (~3ms measured vs ~0.35ms once warm, worse on a throttled shared
   * CPU). Run the same code paths here at boot with dummy rays that
   * hit nothing and panic nobody, so the first player's first shot
   * runs already-compiled code.
   */
  private warmUpShotPaths(): void {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      // Rays from island center and from the beach, level and angled:
      // exercises collider, terrain, smoke-LOS and hit-zone code.
      this.castProjectileRay('__warmup__', 0, 3, 0, dx, 0.02, dz, GAME_CONSTANTS.PISTOL_RANGE);
      this.castProjectileRay('__warmup__', dx * 40, 1.2, dz * 40, -dx, -0.05, -dz, GAME_CONSTANTS.SHOTGUN_RANGE);
    }
    // Panic scan with a radius that matches nobody (far off-island).
    this.npcManager.triggerPanicNear(10000, 10000, GAME_CONSTANTS.PANIC_RADIUS_PISTOL, Date.now());
    // Full shoot paths with a dummy shooter who is not a real player:
    // handleShoot / shotgun pellets / damage / kill-award / witness scan.
    // NPC state touched along the way (panic, damage) is snapshotted and
    // restored, and dummy events are dropped, so boot state is pristine.
    const npcSnapshot = Array.from(this.npcManager.npcs.values()).map((n) => ({ n, ...n }));
    const dummy = {
      id: '__warmup__', name: 'warmup', joined: true, alive: true,
      x: 0, y: 3, z: 0, rotY: 0, scale: 1, state: 'idle', weapon: 'hidden',
      ammo: 999, maxAmmo: 999, clips: 999, reloadStartAt: null, shotgunAmmo: 0,
      lastShotAt: 0, emoteType: null, buryStartAt: null, lootStartAt: null,
      smokeStartAt: null, burrowUntil: 0, smokeBuffUntil: 0,
      score: 0, scoreReachedAt: 0, playerKills: 0, npcKills: 0,
      streak: 0, streakExpiresAt: 0, headshotStreak: 0,
      karma: 0, isDevil: false,
      crabClass: 'assassin', armor: 0, supplyStartAt: null, m16Bloom: 0, hp: 100, maxHp: 100,
      emptyPistolHideAt: 0,
    } as unknown as PlayerEntity;
    const now = Date.now();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      dummy.lastShotAt = 0;
      this.handleShoot(dummy, { type: 'shoot', originX: 0, originY: 3, originZ: 0, dirX: Math.sin(a), dirY: 0.4, dirZ: Math.cos(a) }, now);
    }
    dummy.shotgunAmmo = 3;
    for (let i = 0; i < 3; i++) {
      dummy.lastShotAt = 0;
      this.handleShoot(dummy, { type: 'shoot', originX: 0, originY: 3, originZ: 0, dirX: 0, dirY: 0.4, dirZ: 1 }, now);
    }
    const anyNpc = this.npcManager.npcs.values().next().value;
    if (anyNpc) {
      this.applyProjectileDamage(dummy, { type: 'npc', id: anyNpc.id }, 10, 'pistol', 0, 0, 1, now, 'body', false);
    }
    for (const snap of npcSnapshot) Object.assign(snap.n, snap);
    this.pendingEvents.length = 0;
    this.segmentBlockedBySmoke(0, 0, 10, 10);
    // Warm JSON shapes for shot/hit/kill events.
    JSON.stringify({
      type: 'events',
      events: [
        { type: 'shot', shooterId: 'x', weapon: 'pistol', fromX: 0, fromY: 0, fromZ: 0, toX: 1, toY: 1, toZ: 1, hit: true },
        { type: 'hit', victimId: 'y', victimIsPlayer: true, attackerId: 'x', weapon: 'pistol', damage: 50, hpRemaining: 50, x: 0, y: 0, z: 0, zone: 'body', headshot: false, dirX: 0, dirY: 0, dirZ: 1 },
        { type: 'kill', victimId: 'y', victimIsPlayer: true, victimScale: 1, killerId: 'x', killerName: 'x', weapon: 'pistol', headshot: false, points: 5, streak: 1, x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 1 },
      ],
    });
    this.pendingEvents.length = 0; // dummy rays must not leak events
  }

  private initAmmoBoxes(): void {
    for (let i = 0; i < GAME_CONSTANTS.AMMO_BOX_INITIAL_COUNT; i++) {
      this.trySpawnAmmoBox();
    }
  }

  private trySpawnAmmoBox(): void {
    // Hard cap so boxes never override or crowd the island
    if (this.ammoBoxes.length >= GAME_CONSTANTS.AMMO_BOX_MAX_ACTIVE) return;
    const pos = this.findSpacedItemSpawn();
    if (!pos) return;
    this.ammoBoxes.push({
      id: 'box_' + Math.random().toString(36).slice(2, 8),
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotY: Math.random() * Math.PI * 2,
    });
  }

  private spawnShotgunPickup(): void {
    const pos = this.findSpacedItemSpawn() ?? findSafeBeachSpawn();
    this.shotgunPickup = {
      id: 'sg_' + Math.random().toString(36).slice(2, 8),
      x: pos.x,
      y: pos.y,
      z: pos.z,
    };
  }

  private spawnCoconutPickup(): void {
    const pos = this.findSpacedItemSpawn() ?? findSafeBeachSpawn();
    this.coconutPickup = {
      id: 'cn_' + Math.random().toString(36).slice(2, 8),
      x: pos.x,
      y: pos.y,
      z: pos.z,
    };
  }

  private findSpacedItemSpawn(): { x: number; y: number; z: number } | null {
    for (let attempt = 0; attempt < 40; attempt++) {
      const pos = findSafeBeachSpawn();
      let tooClose = false;
      for (const b of this.ammoBoxes) {
        if (Math.hypot(pos.x - b.x, pos.z - b.z) < 14) {
          tooClose = true;
          break;
        }
      }
      if (
        !tooClose &&
        this.shotgunPickup &&
        Math.hypot(pos.x - this.shotgunPickup.x, pos.z - this.shotgunPickup.z) < 14
      ) {
        tooClose = true;
      }
      if (!tooClose) return pos;
    }
    return null;
  }

  private startLoop(): void {
    const intervalMs = Math.round(1000 / GAME_CONSTANTS.TICK_RATE);
    this.tickHandle = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.1, (now - this.lastTickTime) / 1000);
      this.lastTickTime = now;
      this.tick(dt, now);
    }, intervalMs);
  }

  public stop(): void {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  public handleConnection(ws: WebSocket): void {
    const id = randomCrabId();
    const spawn = findSafeBeachSpawn();
    const entity: PlayerEntity = {
      id,
      ws,
      name: '',
      joined: false,
      alive: false,
      hp: GAME_CONSTANTS.CRAB_MAX_HP,
      maxHp: GAME_CONSTANTS.CRAB_MAX_HP,
      lastDamagedAt: 0,
      respawnAt: 0,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      rotY: 0,
      scale: randomScale(),
      state: 'idle',
      weapon: 'hidden',
      ammo: GAME_CONSTANTS.PISTOL_MAG_SIZE,
      maxAmmo: GAME_CONSTANTS.PISTOL_MAG_SIZE,
      clips: GAME_CONSTANTS.PISTOL_INITIAL_CLIPS,
      reloadStartAt: null,
      shotgunAmmo: 0,
      crabClass: 'assassin',
      armor: 0,
      supplyStartAt: null,
      m16Bloom: 0,
      lastShotAt: 0,
      lastKnifeAt: 0,
      knifeVisibleUntil: 0,
      emptyPistolHideAt: 0,
      buryStartAt: null,
      lootStartAt: null,
      lootBoxId: null,
      smokeStartAt: null,
      smokePackId: null,
      smokeBuffUntil: 0,
      lastInputAt: 0,
      burrowUntil: 0,
      burrowCooldownUntil: 0,
      buryAnchorX: spawn.x,
      buryAnchorZ: spawn.z,
      emoteUntil: 0,
      emoteType: null,
      chatUntil: 0,
      playerKills: 0,
      npcKills: 0,
      score: 0,
      scoreReachedAt: 0,
      shellIdx: 0,
      hatIdx: 0,
      smokeBombs: GAME_CONSTANTS.SMOKE_BOMB_START,
      coconuts: 0,
      coconutCookStartedAt: null,
      lastThrowAt: 0,
      lastTauntAt: 0,
      streak: 0,
      streakExpiresAt: 0,
      streakPausedRemainingMs: 0,
      rollStartedAt: 0,
      lastAcceptedRollAt: 0,
      headshotStreak: 0,
      karma: 0,
      isDevil: false,
      waterSince: null,
      krakenThresholdMs: GAME_CONSTANTS.KRAKEN_WATER_MAX_MS,
      krakenCooldownUntil: 0,
      lastKrakenBubbleAt: 0,
      prevX: spawn.x,
      prevZ: spawn.z,
      moveSpeed: 0,
      speedSamples: [],
      spawnProtectionUntil: 0,
      konamiShades: false,
      konamiUsedRound: 0,
      respects: 0,
      saluteUntil: 0,
      danceUntil: 0,
      sitUntil: 0,
      toiletPending: false,
      cinematicUntil: 0,
      cinematicAnchorX: spawn.x,
      cinematicAnchorZ: spawn.z,
      voiceSpeakingUntil: 0,
      voiceSignalTimes: [],
      voiceSdpTimes: [],
      voiceStateTimes: [],
      sentLeaderboardVersion: -1,
      sentRosterVersion: -1,
    };

    this.clients.set(ws, entity);
    this.playersById.set(id, entity);

    this.send(ws, {
      type: 'lobby_info',
      onlinePlayers: this.getJoinedPlayerCount(),
      npcCount: GAME_CONSTANTS.NPC_TOTAL_COUNT, // 24 regular + coffee (golden transforms one)
      leaderboard: this.getLeaderboard(),
    });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data)) as ClientMessage;
        this.handleMessage(entity, msg, Date.now());
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      this.clients.delete(ws);
      this.playersById.delete(id);
    });
  }

  private handleMessage(player: PlayerEntity, msg: ClientMessage, now: number): void {
    // Cinematic join: only position updates (the drop) and the landing
    // report get through. No shooting/knife/throwing from the parachute,
    // and protection (damagePlayer) means nobody can farm the drop.
    if (
      now < player.cinematicUntil &&
      msg.type !== 'input' &&
      msg.type !== 'cinematic_done' &&
      msg.type !== 'join' &&
      // Voice signaling may set up during the drop; speaking itself
      // is still gated on being alive in the voice_state handler.
      msg.type !== 'voice_signal' &&
      msg.type !== 'voice_state'
    ) {
      return;
    }
    switch (msg.type) {
      case 'join': {
        const firstJoin = !player.joined;
        const wasEmpty = this.getJoinedPlayerCount() === 0;
        player.name = sanitizeName(msg.name);
        // Cosmetics are client-trusted (localStorage progression); the
        // server only sanitizes the enums into range.
        player.shellIdx = clampIdx(msg.shellIdx, SHELL_COLORS.length);
        player.hatIdx = clampIdx(msg.hatIdx, HATS.length);
        player.crabClass = sanitizeCrabClass(msg.crabClass);
        // ?mutator= testing override: first joiner wins if no env is set.
        if (!this.mutatorLocked && msg.mutator && MUTATORS.some((m) => m.id === msg.mutator)) {
          this.mutator = msg.mutator as MutatorId;
          this.mutatorLocked = true;
        }
        player.joined = true;
        if (wasEmpty && this.roundPhase === 'playing') {
          // Fresh island: restart the round clock for the first player.
          this.roundEndsAt = now + envMs('ROUND_MS', GAME_CONSTANTS.ROUND_MS);
          this.scheduleSupplyDrop(now);
        }
        this.spawnPlayer(player, firstJoin, now);
        this.send(player.ws, {
          type: 'welcome',
          playerId: player.id,
          scale: round2(player.scale),
          spawn: { x: round2(player.x), y: round2(player.y), z: round2(player.z) },
          onlinePlayers: this.getJoinedPlayerCount(),
          npcCount: GAME_CONSTANTS.NPC_TOTAL_COUNT, // 24 regular + coffee (golden transforms one)
          cinematicMs: firstJoin ? GAME_CONSTANTS.CINEMATIC_JOIN_MS : 0,
          iceServers: voiceIceServers(),
        });
        break;
      }

      case 'cinematic_done': {
        // Landed or skipped: protection ends now, crab is on the sand.
        if (player.cinematicUntil > 0) {
          player.cinematicUntil = 0;
          player.spawnProtectionUntil = 0;
          player.y = getTerrainHeight(player.x, player.z);
          if (player.state === 'parachuting') player.state = 'idle';
        }
        break;
      }

      case 'input': {
        if (!player.joined || !player.alive) return;

        // Strictly immobilized while holding E to bury/loot/smoke OR burrowed!
        // (Cooking a coconut is NOT immobilizing: movement is slowed by
        // the speed cap below instead.)
        if (this.isHoldEChanneling(player) || now < player.burrowUntil || now < player.sitUntil) {
          player.x = player.buryAnchorX;
          player.z = player.buryAnchorZ;
          player.y = getTerrainHeight(player.x, player.z);
          player.state =
            now < player.sitUntil
              ? 'sit'
              : now < player.burrowUntil
              ? 'burrowed'
              : player.buryStartAt !== null
              ? 'bury_gun'
              : player.smokeStartAt !== null
              ? 'smoking'
              : 'loot_box';
          return;
        }

        const dx = msg.x - player.x;
        const dz = msg.z - player.z;
        const stepDist = Math.hypot(dx, dz);
        // Speed validation: cap the step by elapsed time and the fastest
        // legitimate move (dodge-roll, +25% while cigarette-buffed) plus
        // knockback headroom. Elapsed is capped so a stalled tab cannot
        // bank a teleport, and a small slack absorbs timing jitter.
        const elapsedMs = player.lastInputAt > 0 ? Math.min(250, Math.max(0, now - player.lastInputAt)) : 250;
        player.lastInputAt = now;
        const buffMult = this.isSmokeBuffed(player, now)
          ? GAME_CONSTANTS.SMOKE_SPEED_MULTIPLIER
          : 1;
        // While cooking a coconut the server caps movement at the slowed
        // aim speed (plus a little knockback headroom), matching the
        // client, so a modified client cannot sprint with a lit bomb.
        const speedCap =
          player.coconutCookStartedAt !== null
            ? GAME_CONSTANTS.WALK_SPEED * GAME_CONSTANTS.COCONUT_AIM_MOVE_MULTIPLIER * buffMult + 2
            : Math.max(GAME_CONSTANTS.ROLL_SPEED, GAME_CONSTANTS.SPRINT_SPEED * GAME_CONSTANTS.STRAFE_SPEED_MULTIPLIER) * classSpeedMultiplier(player.crabClass) * buffMult + 6; // roll/strafe + knockback headroom (Tank -18%)
        const maxStep = (speedCap * elapsedMs) / 1000 + 0.35;
        let targetX = msg.x;
        let targetZ = msg.z;
        if (stepDist > maxStep && stepDist > 0.001) {
          targetX = player.x + (dx / stepDist) * maxStep;
          targetZ = player.z + (dz / stepDist) * maxStep;
        }

        // Cinematic drop: the crab may report parachute altitude, but
        // only near its spawn anchor, so protection cannot be spent
        // teleporting across the island.
        const inCinematic = now < player.cinematicUntil;
        if (inCinematic) {
          const adx = targetX - player.cinematicAnchorX;
          const adz = targetZ - player.cinematicAnchorZ;
          const adist = Math.hypot(adx, adz);
          const maxDrift = 14;
          if (adist > maxDrift) {
            targetX = player.cinematicAnchorX + (adx / adist) * maxDrift;
            targetZ = player.cinematicAnchorZ + (adz / adist) * maxDrift;
          }
        }
        const resolved = resolveWorldBoundsAndCollisions(
          targetX,
          targetZ,
          GAME_CONSTANTS.CRAB_BASE_RADIUS * player.scale
        );
        const groundY = getTerrainHeight(resolved.x, resolved.z);

        player.x = resolved.x;
        player.z = resolved.z;
        const maxY = groundY + (inCinematic ? GAME_CONSTANTS.CINEMATIC_DROP_HEIGHT + 2 : 4.5);
        player.y = Math.max(groundY, Math.min(maxY, msg.y));
        player.rotY = Number.isFinite(msg.rotY) ? msg.rotY : player.rotY;

        if (
          player.emoteType === 'dig' &&
          (msg.state === 'walk' || msg.state === 'jump' || msg.state === 'roll' || msg.state === 'cover')
        ) {
          player.emoteType = null;
          player.emoteUntil = 0;
        }

        if (now < player.knifeVisibleUntil && player.state === 'knife_slash') {
          return;
        }

        // Server-observed dodge-roll start, for the seagull's timed-roll
        // escape. Accepted starts are spaced by the roll cooldown so a
        // client cannot spam roll-state toggles to always be "just rolled".
        if (
          msg.state === 'roll' &&
          player.state !== 'roll' &&
          now - player.lastAcceptedRollAt >= GAME_CONSTANTS.ROLL_COOLDOWN_MS
        ) {
          player.rollStartedAt = now;
          player.lastAcceptedRollAt = now;
        }

        if (now < player.danceUntil && now < this.raveUntil) {
          player.state = 'dance'; // taunt-dancing through the rave
        } else if (now < player.saluteUntil) {
          player.state = 'salute'; // paying respects, hold the pose
        } else if (inCinematic && msg.state === 'parachuting') {
          player.state = 'parachuting';
        } else if (player.emoteType === 'dig' && now < player.emoteUntil) {
          player.state = 'dig';
        } else if (msg.state === 'idle' && groundY < 0.08 && player.y <= groundY + 0.15) {
          player.state = 'wade';
        } else {
          player.state = msg.state;
        }
        break;
      }

      case 'shoot': {
        if (!player.joined || !player.alive) return;
        this.handleShoot(player, msg, now);
        break;
      }

      case 'knife': {
        if (!player.joined || !player.alive) return;
        this.handleKnife(player, msg.dirX, msg.dirZ, now);
        break;
      }

      case 'bury_start': {
        if (!player.joined || !player.alive) return;
        if (player.weapon === 'hidden' || player.weapon === 'knife') return; // any firearm can be buried
        if (this.isChanneling(player)) return;
        player.reloadStartAt = null;
        player.buryStartAt = now;
        player.buryAnchorX = player.x;
        player.buryAnchorZ = player.z;
        player.state = 'bury_gun';
        player.emoteType = null;
        break;
      }

      case 'bury_cancel': {
        if (player.buryStartAt !== null) {
          player.buryStartAt = null;
          player.state = 'idle';
        }
        break;
      }

      case 'loot_start': {
        if (!player.joined || !player.alive) return;
        if (this.isChanneling(player) || now < player.burrowUntil) return;
        const box = this.ammoBoxes.find((b) => b.id === msg.boxId);
        if (!box) return;
        if (Math.hypot(player.x - box.x, player.z - box.z) > GAME_CONSTANTS.AMMO_BOX_INTERACT_RANGE + 0.6) {
          return;
        }
        player.lootStartAt = now;
        player.lootBoxId = box.id;
        player.buryAnchorX = player.x;
        player.buryAnchorZ = player.z;
        player.rotY = Math.atan2(box.x - player.x, box.z - player.z);
        player.state = 'loot_box';
        player.emoteType = null;
        break;
      }

      case 'loot_cancel': {
        if (player.lootStartAt !== null) {
          player.lootStartAt = null;
          player.lootBoxId = null;
          player.state = 'idle';
        }
        break;
      }

      case 'smoke_start': {
        // Easter egg: hold E by a shipwreck cigarette pack for 3s.
        if (!player.joined || !player.alive) return;
        if (this.isChanneling(player) || now < player.burrowUntil) return;
        const pack = this.cigarettePacks.find((pk) => pk.id === msg.packId);
        if (!pack || now < pack.availableAt) return;
        if (Math.hypot(player.x - pack.x, player.z - pack.z) > GAME_CONSTANTS.SMOKE_INTERACT_RANGE + 0.6) {
          return;
        }
        player.reloadStartAt = null;
        player.smokeStartAt = now;
        player.smokePackId = pack.id;
        player.buryAnchorX = player.x;
        player.buryAnchorZ = player.z;
        player.rotY = Math.atan2(pack.x - player.x, pack.z - player.z);
        player.state = 'smoking';
        player.emoteType = null;
        break;
      }

      case 'smoke_cancel': {
        this.cancelSmokeChannel(player);
        break;
      }

      case 'pickup_shotgun': {
        if (!player.joined || !player.alive || !this.shotgunPickup || this.isChanneling(player) || now < player.burrowUntil) return;
        const sg = this.shotgunPickup;
        if (Math.hypot(player.x - sg.x, player.z - sg.z) > GAME_CONSTANTS.SHOTGUN_PICKUP_RANGE + 0.6) {
          return;
        }
        player.shotgunAmmo = GAME_CONSTANTS.SHOTGUN_AMMO;
        this.shotgunPickup = null;
        this.nextShotgunSpawnAt = now + (this.mutator === 'shotgun_island' ? 5000 : GAME_CONSTANTS.SHOTGUN_RESPAWN_MS);
        this.pendingEvents.push({
          type: 'shotgun_picked',
          crabId: player.id,
          x: round2(sg.x),
          y: round2(sg.y),
          z: round2(sg.z),
        });
        break;
      }

      case 'reload': {
        if (!player.joined || !player.alive) return;
        if (this.isChanneling(player) || now < player.burrowUntil) return;
        if (player.reloadStartAt !== null) return;
        if (player.ammo >= player.maxAmmo || player.clips <= 0) return;

        player.reloadStartAt = now;
        player.weapon = CRAB_CLASSES[crabClassIndex(player.crabClass)].weapon;
        player.emptyPistolHideAt = 0;
        break;
      }

      case 'burrow': {
        if (!player.joined || !player.alive) return;
        if (this.isChanneling(player)) return;
        if (now < player.burrowUntil || now < player.burrowCooldownUntil) return;
        if (getTerrainHeight(player.x, player.z) < -0.15) return; // Can't burrow in deep surf

        player.reloadStartAt = null;
        player.burrowUntil = now + GAME_CONSTANTS.BURROW_DURATION_MS;
        player.burrowCooldownUntil =
          now + GAME_CONSTANTS.BURROW_DURATION_MS + GAME_CONSTANTS.BURROW_COOLDOWN_MS;
        player.buryAnchorX = player.x;
        player.buryAnchorZ = player.z;
        player.y = getTerrainHeight(player.x, player.z);
        player.state = 'burrowed';
        player.emoteType = null;
        break;
      }

      case 'throw': {
        if (!player.joined || !player.alive) return;
        this.handleThrow(player, msg.kind, msg.dirX, msg.dirY, msg.dirZ, now);
        break;
      }

      case 'pickup_coconut': {
        if (!player.joined || !player.alive || !this.coconutPickup || this.isChanneling(player) || now < player.burrowUntil) return;
        if (player.coconuts >= 1) return;
        const cn = this.coconutPickup;
        if (Math.hypot(player.x - cn.x, player.z - cn.z) > GAME_CONSTANTS.COCONUT_PICKUP_RANGE + 0.6) return;
        player.coconuts = 1;
        this.coconutPickup = null;
        this.nextCoconutSpawnAt =
          now +
          (this.mutator === 'coconut_rain'
            ? GAME_CONSTANTS.COCONUT_RAIN_RESPAWN_MS
            : GAME_CONSTANTS.COCONUT_RESPAWN_MS);
        this.pendingEvents.push({
          type: 'coconut_picked', crabId: player.id,
          x: round2(cn.x), y: round2(cn.y), z: round2(cn.z),
        });
        break;
      }

      case 'coconut_aim_start': {
        if (!player.joined || !player.alive) return;
        this.startCoconutCook(player, now);
        break;
      }

      case 'coconut_release': {
        if (!player.joined || !player.alive) return;
        this.releaseCoconut(player, msg.targetX, msg.targetZ, now);
        break;
      }

      case 'taunt': {
        if (!player.joined || !player.alive) return;
        if (this.isChanneling(player)) return; // no taunting with a lit bomb
        if (now - player.lastTauntAt < GAME_CONSTANTS.TAUNT_COOLDOWN_MS) return;
        player.lastTauntAt = now;
        if (now < this.raveUntil) player.danceUntil = now + 2400;
        this.pendingEvents.push({
          type: 'taunt', crabId: player.id,
          tauntIdx: clampIdx(msg.tauntIdx, TAUNTS.length),
          x: round2(player.x), y: round2(player.y), z: round2(player.z),
        });
        break;
      }

      case 'konami': {
        // Meme egg: sequence done client-side; once per round here.
        if (!player.joined || !player.alive) return;
        if (player.konamiUsedRound === this.roundNumber) return;
        player.konamiUsedRound = this.roundNumber;
        player.konamiShades = true;
        this.pendingEvents.push({
          type: 'konami', crabId: player.id, name: player.name,
          x: round2(player.x), y: round2(player.y), z: round2(player.z),
        });
        break;
      }

      case 'rave_attempt': {
        // Meme egg: [R]x3 near the wreck starts the Crab Rave.
        if (!player.joined || !player.alive || this.roundPhase !== 'playing') return;
        if (now < this.raveUntil || now < this.raveCooldownUntil) return;
        const wreck = getWorldLayout().shipwreck;
        if (Math.hypot(player.x - wreck.x, player.z - wreck.z) > GAME_CONSTANTS.RAVE_WRECK_RADIUS) return;
        const durationMs = envMs('RAVE_DURATION_MS', GAME_CONSTANTS.RAVE_DURATION_MS);
        this.raveUntil = now + durationMs;
        this.raveCooldownUntil = now + envMs('RAVE_COOLDOWN_MS', GAME_CONSTANTS.RAVE_COOLDOWN_MS);
        this.npcManager.setRaving(true, now);
        this.pendingEvents.push({
          type: 'rave_start', crabId: player.id, name: player.name,
          x: round2(player.x), y: round2(player.y), z: round2(player.z),
          durationMs,
        });
        break;
      }

      case 'respects': {
        // Meme egg: [F] by a recent corpse. Once per corpse per player.
        if (!player.joined || !player.alive || this.isChanneling(player)) return;
        if (now < player.saluteUntil) return;
        this.corpses = this.corpses.filter((c) => now < c.until);
        const corpse = this.corpses
          .filter((c) => !c.respectedBy.has(player.id))
          .sort((a, b) =>
            Math.hypot(player.x - a.x, player.z - a.z) -
            Math.hypot(player.x - b.x, player.z - b.z))[0];
        if (!corpse) return;
        if (Math.hypot(player.x - corpse.x, player.z - corpse.z) > GAME_CONSTANTS.RESPECTS_RANGE) return;
        corpse.respectedBy.add(player.id);
        player.respects += 1;
        player.saluteUntil = now + GAME_CONSTANTS.RESPECTS_SALUTE_MS;
        player.state = 'salute';
        player.rotY = Math.atan2(corpse.x - player.x, corpse.z - player.z);
        player.chatText = 'F';
        player.chatUntil = now + 1800;
        this.pendingEvents.push({
          type: 'respects', crabId: player.id, name: player.name,
          x: round2(player.x), y: round2(player.y), z: round2(player.z),
          total: player.respects,
        });
        break;
      }

      case 'toilet_sit': {
        // Meme egg: the golden toilet by the wreck. First sitter per
        // round wins; dying mid-sit releases the throne.
        if (!player.joined || !player.alive || this.roundPhase !== 'playing') return;
        if (this.toiletClaimed || this.isChanneling(player) || now < player.burrowUntil) return;
        const toilet = getWorldLayout().goldenToilet;
        if (Math.hypot(player.x - toilet.x, player.z - toilet.z) > GAME_CONSTANTS.TOILET_RANGE + 0.6) return;
        this.toiletClaimed = true;
        player.toiletPending = true;
        player.sitUntil = now + GAME_CONSTANTS.TOILET_SIT_MS;
        player.buryAnchorX = toilet.x;
        player.buryAnchorZ = toilet.z;
        player.x = toilet.x;
        player.z = toilet.z;
        player.y = toilet.y + 0.55; // seated on the throne
        player.rotY = toilet.rotation;
        player.state = 'sit';
        player.emoteType = null;
        break;
      }

      case 'supply_start': {
        // Hold E by the landed supply crate: 6s unpack channel.
        if (!player.joined || !player.alive) return;
        if (this.isChanneling(player) || now < player.burrowUntil) return;
        const drop = this.supplyDrop;
        if (!drop || drop.state !== 'landed') return;
        if (Math.hypot(player.x - drop.x, player.z - drop.z) > GAME_CONSTANTS.SUPPLY_INTERACT_RANGE + 0.6) return;
        player.reloadStartAt = null;
        player.supplyStartAt = now;
        player.buryAnchorX = player.x;
        player.buryAnchorZ = player.z;
        player.rotY = Math.atan2(drop.x - player.x, drop.z - player.z);
        player.state = 'loot_box';
        player.emoteType = null;
        break;
      }

      case 'supply_cancel': {
        if (player.supplyStartAt !== null) {
          player.supplyStartAt = null;
          player.state = 'idle';
        }
        break;
      }

      case 'set_class': {
        // Class change only between rounds (join screen is the other
        // place); applies on the next spawnPlayer at round start.
        if (!player.joined || this.roundPhase !== 'intermission') return;
        player.crabClass = sanitizeCrabClass(msg.crabClass);
        break;
      }

      case 'voice_signal': {
        this.handleVoiceSignal(player, msg, now);
        break;
      }

      case 'voice_state': {
        if (!player.joined) return;
        if (!rateLimit(player.voiceStateTimes, now, 30, 10000)) return;
        // Ghost rules: dead crabs cannot talk (they hear faintly,
        // client-side). The indicator expires unless heartbeated.
        player.voiceSpeakingUntil =
          msg.speaking === true && player.alive ? now + 1600 : 0;
        break;
      }

      case 'emote': {
        if (!player.joined || !player.alive) return;
        if (this.isChanneling(player) || now < player.burrowUntil) return;
        if (msg.emote === 'talk') {
          player.chatText = pickCrabLine();
          player.chatUntil = now + GAME_CONSTANTS.CHAT_BUBBLE_DURATION_MS;
          player.emoteType = 'talk';
          player.emoteUntil = now + 1200;
        } else if (msg.emote === 'dig') {
          player.emoteType = 'dig';
          player.emoteUntil = now + 3600;
          player.state = 'dig';
        }
        break;
      }
    }
  }

  /** Hold-E channels (bury / loot / smoke) immobilize the player. */
  private isHoldEChanneling(player: PlayerEntity): boolean {
    return player.buryStartAt !== null || player.lootStartAt !== null || player.smokeStartAt !== null || player.supplyStartAt !== null;
  }

  /**
   * Anything that blocks other actions: hold-E channels plus cooking a
   * coconut (which slows movement instead of immobilizing). Shooting,
   * knife, bury/loot/smoke, pickups, burrow, reload, emotes and smoke
   * throws are all blocked while the fuse is lit.
   */
  private isChanneling(player: PlayerEntity): boolean {
    return this.isHoldEChanneling(player) || player.coconutCookStartedAt !== null;
  }

  private isSmokeBuffed(player: PlayerEntity, now: number): boolean {
    return player.alive && now < player.smokeBuffUntil;
  }

  /** Getting hurt (or dying) interrupts the smoke channel; the pack is kept. */
  private cancelSmokeChannel(player: PlayerEntity): void {
    if (player.smokeStartAt !== null) {
      player.smokeStartAt = null;
      player.smokePackId = null;
      if (player.alive && player.state === 'smoking') player.state = 'idle';
    }
  }

  private spawnPlayer(player: PlayerEntity, cinematic = false, now = Date.now()): void {
    const pos = findSafeBeachSpawn();
    player.alive = true;
    player.hp = GAME_CONSTANTS.CRAB_MAX_HP;
    player.maxHp = GAME_CONSTANTS.CRAB_MAX_HP;
    player.lastDamagedAt = 0;
    player.respawnAt = 0;
    player.x = pos.x;
    player.y = pos.y;
    player.z = pos.z;
    player.rotY = Math.random() * Math.PI * 2;
    player.scale = randomScale();
    player.state = cinematic ? 'parachuting' : 'idle';
    // Cinematic join only: start high over the spawn under a canopy,
    // protected until landing/skip (hard-capped). Respawn and round
    // starts call this without the flag and spawn normally.
    player.cinematicUntil = cinematic ? now + GAME_CONSTANTS.CINEMATIC_JOIN_MS + 600 : 0;
    player.spawnProtectionUntil = cinematic ? now + GAME_CONSTANTS.CINEMATIC_PROTECTION_MS : 0;
    player.cinematicAnchorX = pos.x;
    player.cinematicAnchorZ = pos.z;
    if (cinematic) player.y = pos.y + GAME_CONSTANTS.CINEMATIC_DROP_HEIGHT;
    player.weapon = 'hidden';
    // Class loadout: Scout sniper 4+3 mags, Tank M16 30+1 mag and
    // 25 starting armor, Assassin silenced pistol 5+3 clips.
    player.maxAmmo = classMagSize(player.crabClass);
    player.ammo = player.maxAmmo;
    player.clips = classInitialClips(player.crabClass);
    player.armor = player.crabClass === 'tank' ? GAME_CONSTANTS.TANK_START_ARMOR : 0;
    player.supplyStartAt = null;
    player.m16Bloom = 0;
    player.reloadStartAt = null;
    player.shotgunAmmo = this.mutator === 'shotgun_island' ? GAME_CONSTANTS.SHOTGUN_AMMO : 0;
    // Smoke bombs never come free: 0 on spawn/respawn, loot boxes to get 1.
    player.smokeBombs = GAME_CONSTANTS.SMOKE_BOMB_START;
    // Killstreak chain window pauses while dead: with an 8s respawn and a
    // 12s window, an unpaused timer could never chain after respawning.
    if (player.streakPausedRemainingMs > 0) {
      player.streakExpiresAt = Date.now() + player.streakPausedRemainingMs;
      player.streakPausedRemainingMs = 0;
    } else {
      player.streak = 0;
      player.headshotStreak = 0;
      player.streakExpiresAt = 0;
    }
    player.rollStartedAt = 0;
    player.buryStartAt = null;
    player.lootStartAt = null;
    player.lootBoxId = null;
    player.smokeStartAt = null;
    player.smokePackId = null;
    player.smokeBuffUntil = 0;
    player.coconutCookStartedAt = null;
    player.lastInputAt = 0;
    player.burrowUntil = 0;
    player.burrowCooldownUntil = 0;
    player.emptyPistolHideAt = 0;
    player.knifeVisibleUntil = 0;
    player.waterSince = null;
    player.karma = 0; // death/round cleanses karma and the devil form
    player.isDevil = false;
    player.konamiShades = false; // sunglasses drop with the crab
    player.saluteUntil = 0;
    player.sitUntil = 0;
    player.toiletPending = false;
    player.prevX = pos.x;
    player.prevZ = pos.z;
    player.moveSpeed = 0;
    player.speedSamples = [];
    player.emoteType = null;
    player.chatText = undefined;
  }


  // ---- Supply drop --------------------------------------------------
  /** Schedule this round's single drop (2:30 remaining by default). */
  private scheduleSupplyDrop(roundStartAt: number): void {
    const override = envMs('SUPPLY_DROP_AFTER_MS', 0);
    const roundMs = envMs('ROUND_MS', GAME_CONSTANTS.ROUND_MS);
    this.supplyDropAt = override
      ? roundStartAt + override
      : roundStartAt + Math.max(5000, roundMs - GAME_CONSTANTS.SUPPLY_DROP_AT_REMAINING_MS);
    this.supplyDrop = null;
  }

  private updateSupplyDrop(now: number): void {
    if (this.roundPhase !== 'playing') return;
    if (!this.supplyDrop) {
      if (
        this.supplyDroppedRound !== this.roundNumber &&
        this.supplyDropAt > 0 &&
        now >= this.supplyDropAt &&
        this.getJoinedPlayerCount() > 0
      ) {
        const pos = findSafeBeachSpawn();
        this.supplyDrop = {
          x: pos.x, y: pos.y + GAME_CONSTANTS.SUPPLY_DROP_HEIGHT, z: pos.z,
          groundY: pos.y, state: 'falling', spawnedAt: now,
          claimerId: null, claimerName: '',
        };
        this.supplyDroppedRound = this.roundNumber;
        this.pendingEvents.push({ type: 'supply_drop', x: round2(pos.x), z: round2(pos.z) });
      }
      return;
    }
    const drop = this.supplyDrop;
    if (drop.state === 'falling') {
      const t = Math.min(1, (now - drop.spawnedAt) / envMs('SUPPLY_FALL_MS', GAME_CONSTANTS.SUPPLY_DROP_FALL_MS));
      // Ease-out parachute descent with a gentle sway.
      drop.y = drop.groundY + GAME_CONSTANTS.SUPPLY_DROP_HEIGHT * (1 - t) * (1 - t * 0.35);
      if (t >= 1) {
        drop.y = drop.groundY;
        drop.state = 'landed';
      }
    }
  }

  /** Unpack finished: full HP, full armor, full ammo + throwables. */
  private claimSupplyDrop(player: PlayerEntity, now: number): void {
    const drop = this.supplyDrop;
    if (!drop || drop.state !== 'landed') return;
    drop.state = 'claimed';
    drop.claimerId = player.id;
    drop.claimerName = player.name;
    player.hp = player.maxHp;
    player.armor = GAME_CONSTANTS.ARMOR_MAX;
    player.maxAmmo = classMagSize(player.crabClass);
    player.ammo = player.maxAmmo;
    player.clips = classInitialClips(player.crabClass);
    if (player.shotgunAmmo > 0) player.shotgunAmmo = GAME_CONSTANTS.SHOTGUN_AMMO;
    player.smokeBombs = Math.max(player.smokeBombs, 1);
    player.coconuts = Math.max(player.coconuts, 1);
    player.reloadStartAt = null;
    this.pendingEvents.push({
      type: 'supply_claimed', crabId: player.id, name: player.name,
      x: round2(drop.x), y: round2(drop.y), z: round2(drop.z),
    });
    void now;
  }

  private supplyDropSnapshot(now: number): SupplyDropSnapshot | null {
    const drop = this.supplyDrop;
    if (!drop) return null;
    const unpacker = [...this.clients.values()].find(
      (pl) => pl.supplyStartAt !== null && pl.alive
    );
    return {
      x: round2(drop.x), y: round2(drop.y), z: round2(drop.z),
      state: drop.state,
      fallProgress:
        drop.state === 'falling'
          ? Math.min(1, (now - drop.spawnedAt) / envMs('SUPPLY_FALL_MS', GAME_CONSTANTS.SUPPLY_DROP_FALL_MS))
          : 1,
      claimerName: drop.state === 'claimed' ? drop.claimerName : unpacker?.name,
    };
  }

  // ---- Arcade: scoring + streaks --------------------------------------

  /** Final minute of a playing round (crescendo window). */
  private isFinalMinute(now: number): boolean {
    return (
      this.roundPhase === 'playing' &&
      this.roundEndsAt - now <= GAME_CONSTANTS.FINAL_MINUTE_MS &&
      this.roundEndsAt > now
    );
  }

  private pointsMultiplier(now: number): number {
    // Cap x2 total: final minute on Double Points day stays x2, not x4.
    const mutatorMult = this.mutator === 'double_points' ? 2 : 1;
    const finalMult = this.isFinalMinute(now) ? GAME_CONSTANTS.FINAL_MINUTE_POINTS_MULTIPLIER : 1;
    return Math.max(mutatorMult, finalMult);
  }

  /**
   * Central kill awarding: points (mutator-aware), killstreak chain +
   * announcement.
   * Any kill chains the streak; bonus points only on player kills.
   */
  private awardKill(
    killer: PlayerEntity,
    victimIsPlayer: boolean,
    golden: boolean,
    headshot: boolean,
    victimX: number,
    victimZ: number,
    now: number,
    victimWasDevil = false
  ): { points: number; streak: number } {
    killer.streak = now < killer.streakExpiresAt ? killer.streak + 1 : 1;
    killer.streakExpiresAt = now + GAME_CONSTANTS.STREAK_WINDOW_MS;
    killer.headshotStreak = headshot ? killer.headshotStreak + 1 : 0;

    const base = golden
      ? GAME_CONSTANTS.GOLDEN_KILL_POINTS
      : victimIsPlayer
        ? GAME_CONSTANTS.PLAYER_KILL_POINTS
        : GAME_CONSTANTS.NPC_KILL_POINTS;
    const bonus = victimIsPlayer
      ? Math.min(killer.streak - 1, GAME_CONSTANTS.STREAK_BONUS_CAP) +
        (victimWasDevil ? GAME_CONSTANTS.DEVIL_BOUNTY_POINTS : 0)
      : 0;
    const points = (base + bonus) * this.pointsMultiplier(now);
    killer.score += points;
    killer.scoreReachedAt = now;
    if (victimIsPlayer) killer.playerKills += 1;
    else killer.npcKills += 1;

    if (killer.streak >= 2) {
      this.pendingEvents.push({
        type: 'streak', crabId: killer.id, killerName: killer.name,
        streak: killer.streak, headshot,
      });
    }
    // NOTE: no karma here. Crab kills (NPC, golden, player) never stain
    // the soul; karma comes only from killing ANIMALS (parrots and
    // seagulls) — see killAnimal / applyAnimalKarma.
    return { points, streak: killer.streak };
  }

  /**
   * Karma: killing an ANIMAL (parrot or seagull) stains the soul.
   * Hidden count, just a "-1 karma" popup on the killer's screen; at
   * the threshold (2) the killer becomes THE DEVIL until death.
   */
  private applyAnimalKarma(killer: PlayerEntity, x: number, y: number, z: number): void {
    this.applyKarma(killer, 1, x, y, z);
  }

  private applyKarma(
    killer: PlayerEntity, amount: number, x: number, y: number, z: number,
    reason?: 'coffee'
  ): void {
    killer.karma += amount;
    this.pendingEvents.push({
      type: 'karma',
      crabId: killer.id,
      delta: -amount,
      reason,
      x: round2(x),
      y: round2(y),
      z: round2(z),
    });
    if (!killer.isDevil && killer.karma >= GAME_CONSTANTS.KARMA_DEVIL_THRESHOLD) {
      killer.isDevil = true;
      this.pendingEvents.push({
        type: 'devil_transform',
        crabId: killer.id,
        name: killer.name,
        x: round2(killer.x),
        y: round2(killer.y),
        z: round2(killer.z),
      });
    }
  }

  /** Remember a death spot so [F] respects can find the shell. */
  private noteCorpse(x: number, y: number, z: number, now: number): void {
    this.corpses.push({
      id: 'corpse_' + Math.random().toString(36).slice(2, 8),
      x, y, z,
      until: now + GAME_CONSTANTS.CORPSE_TTL_MS,
      respectedBy: new Set(),
    });
    if (this.corpses.length > 40) this.corpses.splice(0, this.corpses.length - 40);
  }

  /**
   * Credit a player-caused NPC kill: normal award, or the Monday
   * coffee crab special case (0 points, no streak, -2 karma = instant
   * devil). Also notes the corpse for [F] respects either way.
   */
  private creditNpcKill(
    killer: PlayerEntity,
    npc: { x: number; y: number; z: number; golden?: boolean; coffee?: boolean },
    headshot: boolean,
    now: number
  ): { points: number; streak: number } {
    this.noteCorpse(npc.x, npc.y, npc.z, now);
    if (npc.coffee) {
      this.applyKarma(killer, GAME_CONSTANTS.COFFEE_KARMA, npc.x, npc.y, npc.z, 'coffee');
      return { points: 0, streak: killer.streak };
    }
    return this.awardKill(killer, false, !!npc.golden, headshot, npc.x, npc.z, now);
  }

  /**
   * Kill a parrot or predator seagull (1 HP: any weapon hit kills).
   * Pays 0 points and does not chain killstreaks — karma is the price.
   * A killed parrot stops squawking and is replaced after
   * PARROT_RESPAWN_MS; a killed seagull is removed mid-dive, cancelling
   * its strike (the next dive comes on the normal schedule).
   * Returns false if the animal was already dead/gone (e.g. extra
   * shotgun pellets in the same blast).
   */
  private killAnimal(
    killer: PlayerEntity,
    kind: 'parrot' | 'seagull' | AnimalKind,
    id: string,
    weapon: 'pistol' | 'shotgun' | 'knife' | 'coconut' | 'sniper' | 'm16' | 'silenced',
    damage: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    now: number
  ): boolean {
    let pos: { x: number; y: number; z: number; colorIdx?: number } | null = null;
    if (kind === 'parrot') {
      pos = this.parrotManager.killParrot(id, now);
    } else if (kind === 'seagull') {
      const idx = this.seagulls.findIndex((g) => g.id === id);
      if (idx >= 0) {
        const g = this.seagulls[idx];
        pos = { x: g.x, y: g.y, z: g.z };
        this.seagulls.splice(idx, 1); // strike cancelled with the gull
      }
    } else {
      const res = this.wildlifeManager.damage(id, damage, now);
      if (!res) return false;
      this.pendingEvents.push({
        type: 'hit', victimId: id, victimIsPlayer: false,
        attackerId: killer.id, weapon, damage,
        hpRemaining: Math.round(res.animal.hp),
        x: round2(res.animal.x), y: round2(res.animal.y), z: round2(res.animal.z),
        animal: kind,
        dirX: round2(dirX), dirY: round2(dirY), dirZ: round2(dirZ),
      });
      if (!res.killed) return true;
      this.pendingEvents.push({
        type: 'kill', victimId: id, victimIsPlayer: false,
        victimName: ANIMAL_NAMES[kind],
        victimScale: 1, killerId: killer.id, killerName: killer.name,
        weapon, points: 0, streak: killer.streak,
        animal: kind,
        x: round2(res.animal.x), y: round2(res.animal.y), z: round2(res.animal.z),
        dirX: round2(dirX), dirY: round2(dirY), dirZ: round2(dirZ),
      });
      this.applyAnimalKarma(killer, res.animal.x, res.animal.y, res.animal.z);
      return true;
    }
    if (!pos) return false;
    this.pendingEvents.push({
      type: 'hit', victimId: id, victimIsPlayer: false,
      attackerId: killer.id, weapon, damage,
      hpRemaining: 0,
      x: round2(pos.x), y: round2(pos.y), z: round2(pos.z),
      animal: kind,
      dirX: round2(dirX), dirY: round2(dirY), dirZ: round2(dirZ),
    });
    this.pendingEvents.push({
      type: 'kill', victimId: id, victimIsPlayer: false,
      victimName: kind === 'parrot' ? 'Parrot' : 'Wild Seagull',
      victimScale: 1, killerId: killer.id, killerName: killer.name,
      weapon, points: 0, streak: killer.streak,
      animal: kind, animalColorIdx: pos.colorIdx,
      x: round2(pos.x), y: round2(pos.y), z: round2(pos.z),
      dirX: round2(dirX), dirY: round2(dirY), dirZ: round2(dirZ),
    });
    this.applyAnimalKarma(killer, pos.x, pos.y, pos.z);
    return true;
  }

  private segmentBlockedBySmoke(x1: number, z1: number, x2: number, z2: number): boolean {
    for (const cloud of this.smokeClouds) {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const lenSq = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((cloud.x - x1) * dx + (cloud.z - z1) * dz) / lenSq));
      const px = x1 + dx * t - cloud.x;
      const pz = z1 + dz * t - cloud.z;
      if (px * px + pz * pz < (cloud.radius * 0.85) ** 2) return true;
    }
    return false;
  }

  // ---- Arcade: throwables ----------------------------------------------

  /**
   * [G] smoke bomb: instant throw along the camera direction.
   * Coconut bombs no longer throw from here: hold [H] to aim/cook and
   * release to throw (startCoconutCook / releaseCoconut below).
   */
  private handleThrow(
    player: PlayerEntity,
    kind: 'smoke' | 'coconut',
    rawDx: number, rawDy: number, rawDz: number,
    now: number
  ): void {
    if (kind !== 'smoke') return; // coconut requires hold-[H] aim + release
    if (this.roundPhase !== 'playing') return;
    if (this.isChanneling(player) || now < player.burrowUntil) return;
    if (now - player.lastThrowAt < GAME_CONSTANTS.THROW_COOLDOWN_MS) return;
    if (player.smokeBombs <= 0) return; // 0 on spawn; crates grant the 1
    const start = throwOriginVelocity(player.x, player.y, player.z, player.scale, rawDx, rawDy, rawDz);
    if (!start) return;
    player.smokeBombs -= 1;
    player.lastThrowAt = now;
    player.emoteType = null;
    player.rotY = Math.atan2(rawDx, rawDz);
    this.projectiles.push({
      id: 'pr_' + Math.random().toString(36).slice(2, 8),
      kind,
      ownerId: player.id,
      ...start,
      landedAt: null,
      cookStartedAt: null,
      landedFuseMs: GAME_CONSTANTS.COCONUT_FUSE_MS,
    });
    this.pendingEvents.push({
      type: 'throw', crabId: player.id, kind,
      x: round2(player.x), y: round2(player.y), z: round2(player.z),
    });
  }

  /**
   * [H] pressed: light the coconut fuse. The bomb is consumed into the
   * claw immediately and cooks for COCONUT_COOK_MS (3s): release [H] to
   * throw along the previewed trajectory, or it explodes in hand. There
   * is no cancel; movement slows and other actions are blocked.
   */
  private startCoconutCook(player: PlayerEntity, now: number): void {
    if (this.roundPhase !== 'playing') return;
    if (player.coconuts <= 0 || player.coconutCookStartedAt !== null) return;
    if (this.isChanneling(player) || now < player.burrowUntil) return;
    if (player.reloadStartAt !== null) return;
    player.coconuts -= 1;
    player.coconutCookStartedAt = now;
    player.emoteType = null;
  }

  /**
   * [H] released: throw the cooking coconut to the mouse-aimed ground
   * target. The shared solver clamps the target to the 4-34u ring and
   * produces the exact arc the client previewed.
   */
  private releaseCoconut(
    player: PlayerEntity,
    targetX: number, targetZ: number,
    now: number
  ): void {
    const cookStartedAt = player.coconutCookStartedAt;
    if (cookStartedAt === null) return;
    // Released after the deadline (raced the tick): it goes off in hand.
    if (now - cookStartedAt >= GAME_CONSTANTS.COCONUT_COOK_MS) {
      this.explodeCookedCoconutInHand(player, now);
      return;
    }
    const start = solveTargetedThrow(
      player.x, player.y, player.z, player.scale, targetX, targetZ, getTerrainHeight
    );
    if (!start) return; // non-finite target: still cooking, clock runs
    player.coconutCookStartedAt = null;
    player.lastThrowAt = now;
    player.emoteType = null;
    player.rotY = Math.atan2(start.targetX - player.x, start.targetZ - player.z);
    this.projectiles.push({
      id: 'pr_' + Math.random().toString(36).slice(2, 8),
      kind: 'coconut',
      ownerId: player.id,
      x: start.x, y: start.y, z: start.z,
      vx: start.vx, vy: start.vy, vz: start.vz,
      landedAt: null,
      cookStartedAt,
      landedFuseMs: GAME_CONSTANTS.COCONUT_FUSE_MS, // refined on landing
    });
    this.pendingEvents.push({
      type: 'throw', crabId: player.id, kind: 'coconut',
      x: round2(player.x), y: round2(player.y), z: round2(player.z),
    });
  }

  /** Cook clock ran out: the coconut explodes in the holder's claw. */
  private explodeCookedCoconutInHand(player: PlayerEntity, now: number): void {
    player.coconutCookStartedAt = null;
    player.lastThrowAt = now;
    this.explodeCoconut(
      {
        id: 'pr_cooked_' + player.id,
        kind: 'coconut',
        ownerId: player.id,
        x: player.x,
        y: player.y + 1.1 * player.scale,
        z: player.z,
        vx: 0, vy: 0, vz: 0,
        landedAt: now,
        cookStartedAt: null,
        landedFuseMs: 0,
      },
      now,
      true
    );
  }

  /** Tick: any coconut held the full cook time explodes in hand. */
  private updateCoconutCooking(now: number): void {
    for (const player of Array.from(this.playersById.values())) {
      if (!player.joined || !player.alive) continue;
      if (player.coconutCookStartedAt === null) continue;
      if (now - player.coconutCookStartedAt >= GAME_CONSTANTS.COCONUT_COOK_MS) {
        this.explodeCookedCoconutInHand(player, now);
      }
    }
  }

  private updateProjectiles(dt: number, now: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.landedAt === null) {
        pr.vy -= GAME_CONSTANTS.GRAVITY * 0.82 * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        // Direct crab impact detonates a coconut immediately.
        if (pr.kind === 'coconut' && this.projectileHitsCrab(pr)) {
          this.projectiles.splice(i, 1);
          this.explodeCoconut(pr, now);
          continue;
        }
        const groundY = getTerrainHeight(pr.x, pr.z);
        if (pr.y <= groundY + 0.28) {
          pr.y = groundY + 0.28;
          pr.landedAt = now;
          if (pr.kind === 'coconut' && pr.cookStartedAt !== null) {
            // Landed fuse = cook time left, clamped: a well-cooked bomb
            // pops almost on landing, a quick tap keeps the 1.6s fuse.
            pr.landedFuseMs = coconutLandedFuseMs(pr.cookStartedAt, now);
          }
          if (pr.kind === 'smoke') {
            this.projectiles.splice(i, 1);
            this.spawnSmokeCloud(pr.x, pr.y, pr.z, now);
            continue;
          }
        }
      } else if (pr.kind === 'coconut' && now - pr.landedAt >= pr.landedFuseMs) {
        this.projectiles.splice(i, 1);
        this.explodeCoconut(pr, now);
      }
    }
    this.smokeClouds = this.smokeClouds.filter((c) => now < c.until);
  }

  private projectileHitsCrab(pr: ProjectileEntity): boolean {
    for (const other of this.playersById.values()) {
      if (!other.joined || !other.alive || other.id === pr.ownerId) continue;
      if (Math.hypot(other.x - pr.x, other.z - pr.z) < 1.15 &&
          Math.abs(other.y + 0.6 - pr.y) < 1.2) return true;
    }
    for (const npc of this.npcManager.npcs.values()) {
      if (npc.state === 'dead') continue;
      if (Math.hypot(npc.x - pr.x, npc.z - pr.z) < 1.1 &&
          Math.abs(npc.y + 0.6 - pr.y) < 1.2) return true;
    }
    for (const t of this.parrotManager.getTargets()) {
      if (Math.hypot(t.x - pr.x, t.y - pr.y, t.z - pr.z) < 0.9) return true;
    }
    for (const g of this.seagulls) {
      if (Math.hypot(g.x - pr.x, g.y - pr.y, g.z - pr.z) < 1.0) return true;
    }
    return false;
  }

  private spawnSmokeCloud(x: number, y: number, z: number, now: number): void {
    this.smokeClouds.push({
      id: 'sc_' + Math.random().toString(36).slice(2, 8),
      x, y, z,
      radius: GAME_CONSTANTS.SMOKE_CLOUD_RADIUS,
      until: now + GAME_CONSTANTS.SMOKE_CLOUD_MS,
    });
    // NPCs inside the cloud panic and scatter.
    this.npcManager.triggerPanicNear(x, z, GAME_CONSTANTS.SMOKE_CLOUD_RADIUS, now);
    this.wildlifeManager.scareNear(x, z, GAME_CONSTANTS.SMOKE_CLOUD_RADIUS);
    this.pendingEvents.push({
      type: 'smoke_cloud', x: round2(x), y: round2(y), z: round2(z),
      radius: GAME_CONSTANTS.SMOKE_CLOUD_RADIUS,
    });
  }

  private explodeCoconut(pr: ProjectileEntity, now: number, inHand = false): void {
    const owner = this.playersById.get(pr.ownerId);
    const radius = GAME_CONSTANTS.COCONUT_RADIUS;
    this.npcManager.triggerStampede(pr.x, pr.z, radius + 9, now);
    this.wildlifeManager.scareNear(pr.x, pr.z, radius + 9);
    this.pendingEvents.push({
      type: 'explosion', x: round2(pr.x), y: round2(pr.y), z: round2(pr.z),
      radius, knockDirX: 0, knockDirZ: 0, knockPower: 0,
      concussionRadius: GAME_CONSTANTS.CONCUSSION_RADIUS,
      concussionMs: GAME_CONSTANTS.CONCUSSION_MS,
      inHand,
    });

    // Players (self-damage included; burrowed crabs are safe underground.
    // Inner lethal zone kills outright even through a dodge-roll; roll
    // only halves the outer falloff. See coconutDamage in constants.)
    for (const victim of Array.from(this.playersById.values())) {
      if (!victim.joined || !victim.alive || now < victim.burrowUntil) continue;
      const dx = victim.x - pr.x;
      const dz = victim.z - pr.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;
      const dmg = coconutDamage(dist, victim.state === 'roll');
      const inv = dist > 0.01 ? 1 / dist : 0;
      const isSelf = owner !== undefined && victim.id === owner.id;
      this.damagePlayer(
        victim, dmg, pr.ownerId, owner?.name ?? 'Coconut', 'coconut',
        dx * inv, 0.55, dz * inv, now,
        isSelf ? undefined : owner, undefined, false,
        dist <= GAME_CONSTANTS.COCONUT_LETHAL_RADIUS // lethal core pierces armor
      );
      if (isSelf && victim.hp <= 0) {
        // Suicide by coconut: no points; streak window pauses while dead.
      }
    }

    // NPCs + golden crab.
    for (const npc of Array.from(this.npcManager.npcs.values())) {
      if (npc.state === 'dead') continue;
      const dx = npc.x - pr.x;
      const dz = npc.z - pr.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;
      const dmg = coconutDamage(dist, false);
      const res = this.npcManager.damageNpc(npc.id, dmg, now, pr.x, pr.z);
      if (!res || !owner) continue;
      const inv = dist > 0.01 ? 1 / dist : 0;
      this.pendingEvents.push({
        type: 'hit', victimId: res.npc.id, victimIsPlayer: false,
        attackerId: owner.id, weapon: 'coconut', damage: dmg,
        hpRemaining: Math.round(res.npc.hp),
        x: round2(res.npc.x), y: round2(res.npc.y), z: round2(res.npc.z),
        dirX: round2(dx * inv), dirY: 0.55, dirZ: round2(dz * inv),
      });
      if (res.killed) {
        const golden = !!res.npc.golden;
        const award = this.creditNpcKill(owner, res.npc, false, now);
        this.pendingEvents.push({
          type: 'kill', victimId: res.npc.id, victimIsPlayer: false,
          victimScale: round2(res.npc.scale), killerId: owner.id,
          victimName: res.npc.coffee ? 'Monday Crab' : undefined,
          coffee: !!res.npc.coffee,
          killerName: owner.name, weapon: 'coconut',
          points: award.points, streak: award.streak, golden,
          x: round2(res.npc.x), y: round2(res.npc.y), z: round2(res.npc.z),
          dirX: round2(dx * inv), dirY: 0.55, dirZ: round2(dz * inv),
        });
        if (golden) this.onGoldenKilled(now);
      }
    }

    // Animals in the blast (parrots/seagulls/turtles/snakes/iguanas):
    // coconut kills of animals cost karma like any other weapon.
    if (owner) {
      const animalTargets: Array<{ kind: 'parrot' | 'seagull' | AnimalKind; id: string; x: number; y: number; z: number }> = [
        ...this.parrotManager.getTargets().map((t) => ({ kind: 'parrot' as const, ...t })),
        ...this.seagulls.map((g) => ({ kind: 'seagull' as const, id: g.id, x: g.x, y: g.y, z: g.z })),
        ...Array.from(this.wildlifeManager.animals.values())
          .filter((a) => a.alive)
          .map((a) => ({ kind: a.kind, id: a.id, x: a.x, y: a.y, z: a.z })),
      ];
      for (const t of animalTargets) {
        const dx = t.x - pr.x;
        const dy = t.y - pr.y;
        const dz = t.z - pr.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > radius) continue;
        const inv = dist > 0.01 ? 1 / dist : 0;
        this.killAnimal(
          owner, t.kind, t.id, 'coconut', coconutDamage(Math.hypot(dx, dz), false),
          dx * inv, Math.max(0.3, dy * inv), dz * inv, now
        );
      }
    }
  }

  private onGoldenKilled(now: number): void {
    if (this.goldenNpcId) this.npcManager.removeGolden(this.goldenNpcId);
    this.goldenNpcId = null;
    this.scheduleNextGolden(now);
  }

  private scheduleNextGolden(now: number): void {
    const override = envMs('GOLDEN_INTERVAL_MS', 0);
    if (override > 0) {
      this.nextGoldenAt = now + override;
    } else if (this.mutator === 'golden_hour') {
      this.nextGoldenAt = now + 60000 + Math.random() * 30000;
    } else {
      this.nextGoldenAt =
        now + GAME_CONSTANTS.GOLDEN_INTERVAL_MIN_MS +
        Math.random() * (GAME_CONSTANTS.GOLDEN_INTERVAL_MAX_MS - GAME_CONSTANTS.GOLDEN_INTERVAL_MIN_MS);
    }
  }

  private handleShoot(
    shooter: PlayerEntity,
    msg: Extract<ClientMessage, { type: 'shoot' }>,
    now: number
  ): void {
    if (this.roundPhase !== 'playing') return;
    if (this.isChanneling(shooter) || now < shooter.burrowUntil) return;

    const len = Math.hypot(msg.dirX, msg.dirY, msg.dirZ);
    if (len < 0.001) return;
    const dx = msg.dirX / len;
    const dy = msg.dirY / len;
    const dz = msg.dirZ / len;

    // Special Shotgun fires first if carried!
    if (shooter.shotgunAmmo > 0) {
      this.handleShotgunBlast(shooter, dx, dy, dz, now);
      return;
    }

    if (shooter.ammo <= 0 || shooter.reloadStartAt !== null) return;
    if (now - shooter.lastShotAt < classCooldownMs(shooter.crabClass)) return;

    // Class weapon: Scout sniper / Tank M16 / Assassin silenced pistol.
    const cls = shooter.crabClass;
    const weapon = CRAB_CLASSES[crabClassIndex(cls)].weapon;
    // M16 recoil bloom: sustained fire widens the cone, pauses reset it.
    let sdx = dx, sdy = dy, sdz = dz;
    if (cls === 'tank') {
      shooter.m16Bloom =
        now - shooter.lastShotAt < 300
          ? Math.min(GAME_CONSTANTS.M16_SPREAD_BLOOM_MAX, shooter.m16Bloom + 0.004)
          : GAME_CONSTANTS.M16_SPREAD_BASE;
      const spread = shooter.m16Bloom *
        (this.isSmokeBuffed(shooter, now) ? GAME_CONSTANTS.SMOKE_FOCUS_SPREAD_MULTIPLIER : 1);
      sdx += (Math.random() - 0.5) * 2 * spread;
      sdy += (Math.random() - 0.5) * 2 * spread;
      sdz += (Math.random() - 0.5) * 2 * spread;
      const l = Math.hypot(sdx, sdy, sdz) || 1;
      sdx /= l; sdy /= l; sdz /= l;
    }

    shooter.lastShotAt = now;
    shooter.ammo -= 1;
    shooter.weapon = weapon;
    shooter.emoteType = null;
    shooter.rotY = Math.atan2(dx, dz);

    // Only auto-hide the empty gun if completely out of clips too; otherwise wait for [R] reload or [E] bury!
    if (shooter.ammo === 0 && shooter.clips === 0) {
      shooter.emptyPistolHideAt = now + 950;
    }

    const ox = shooter.x + sdx * 0.7;
    const oy = shooter.y + 0.65 * shooter.scale;
    const oz = shooter.z + sdz * 0.7;
    const range =
      cls === 'scout' ? GAME_CONSTANTS.SNIPER_RANGE
      : cls === 'tank' ? GAME_CONSTANTS.M16_RANGE
      : GAME_CONSTANTS.PISTOL_RANGE;
    const rayRes = this.castProjectileRay(shooter.id, ox, oy, oz, sdx, sdy, sdz, range);

    // Panic radius: silenced pistol barely ripples the beach; sniper
    // and M16 announce themselves to everyone.
    const panicRadius =
      cls === 'assassin' ? GAME_CONSTANTS.SILENCED_PANIC_RADIUS
      : cls === 'scout' ? GAME_CONSTANTS.PANIC_RADIUS_SHOTGUN
      : GAME_CONSTANTS.PANIC_RADIUS_PISTOL;
    this.npcManager.triggerPanicNear(shooter.x, shooter.z, panicRadius, now);
    if (shooter.id !== '__warmup__') {
      this.wildlifeManager.scareNear(shooter.x, shooter.z, panicRadius);
    }

    this.pendingEvents.push({
      type: 'shot',
      shooterId: shooter.id,
      weapon,
      fromX: round2(ox),
      fromY: round2(oy),
      fromZ: round2(oz),
      toX: round2(rayRes.toX),
      toY: round2(rayRes.toY),
      toZ: round2(rayRes.toZ),
      hit: rayRes.hitTarget !== null,
    });

    if (rayRes.hitTarget) {
      const zone = rayRes.zone ?? 'body';
      const dmg =
        cls === 'scout'
          ? GAME_CONSTANTS.SNIPER_DAMAGE // one-shot kill, any zone
          : cls === 'tank'
            ? zone === 'head'
              ? GAME_CONSTANTS.M16_DAMAGE_HEAD
              : zone === 'limb'
                ? GAME_CONSTANTS.M16_DAMAGE_LIMB
                : GAME_CONSTANTS.M16_DAMAGE_BODY
            : zone === 'head'
              ? GAME_CONSTANTS.PISTOL_HEADSHOT_DAMAGE
              : zone === 'limb'
                ? GAME_CONSTANTS.PISTOL_LIMB_DAMAGE
                : GAME_CONSTANTS.PISTOL_DAMAGE;
      this.applyProjectileDamage(shooter, rayRes.hitTarget, dmg, weapon, sdx, sdy, sdz, now, zone);
    }
  }

  private handleShotgunBlast(
    shooter: PlayerEntity,
    dx: number,
    dy: number,
    dz: number,
    now: number
  ): void {
    if (now - shooter.lastShotAt < GAME_CONSTANTS.SHOTGUN_COOLDOWN_MS) return;

    shooter.lastShotAt = now;
    shooter.shotgunAmmo -= 1;
    shooter.weapon = 'shotgun';
    shooter.emoteType = null;
    shooter.rotY = Math.atan2(dx, dz);

    if (shooter.shotgunAmmo === 0) {
      shooter.emptyPistolHideAt = now + 950;
    }

    const ox = shooter.x + dx * 0.8;
    const oy = shooter.y + 0.65 * shooter.scale;
    const oz = shooter.z + dz * 0.8;

    // Build orthonormal basis around aim direction for conical multi-pellet spread
    const upX = Math.abs(dy) > 0.9 ? 1 : 0;
    const upY = Math.abs(dy) > 0.9 ? 0 : 1;
    const upZ = 0;
    let rx = upY * dz - upZ * dy;
    let ry = upZ * dx - upX * dz;
    let rz = upX * dy - upY * dx;
    const rLen = Math.hypot(rx, ry, rz) || 1;
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;

    const ux = dy * rz - dz * ry;
    const uy = dz * rx - dx * rz;
    const uz = dx * ry - dy * rx;

    const pellets: Array<{ toX: number; toY: number; toZ: number }> = [];
    const damageMap = new Map<
      string,
      {
        target: ProjectileTarget;
        dmg: number;
        zone: HitZone;
        headshot: boolean;
      }
    >();

    for (let i = 0; i < GAME_CONSTANTS.SHOTGUN_PELLETS; i++) {
      // Center pellet dead-on + 6 pellets distributed in an even ring with slight jitter
      let spreadR = 0;
      let spreadA = 0;
      if (i > 0) {
        spreadA = ((i - 1) / (GAME_CONSTANTS.SHOTGUN_PELLETS - 1)) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        // Cigarette "focus": tighter pellet cone while buffed.
        const spreadBase =
          GAME_CONSTANTS.SHOTGUN_SPREAD *
          (this.isSmokeBuffed(shooter, now) ? GAME_CONSTANTS.SMOKE_FOCUS_SPREAD_MULTIPLIER : 1);
        spreadR = spreadBase * (0.42 + Math.random() * 0.58);
      }
      const offR = Math.cos(spreadA) * spreadR;
      const offU = Math.sin(spreadA) * spreadR;

      let pdx = dx + rx * offR + ux * offU;
      let pdy = dy + ry * offR + uy * offU;
      let pdz = dz + rz * offR + uz * offU;
      const pLen = Math.hypot(pdx, pdy, pdz) || 1;
      pdx /= pLen;
      pdy /= pLen;
      pdz /= pLen;

      const res = this.castProjectileRay(
        shooter.id,
        ox,
        oy,
        oz,
        pdx,
        pdy,
        pdz,
        GAME_CONSTANTS.SHOTGUN_RANGE
      );
      pellets.push({
        toX: round2(res.toX),
        toY: round2(res.toY),
        toZ: round2(res.toZ),
      });

      if (res.hitTarget) {
        const zone = res.zone ?? 'body';
        const pelletDmg =
          GAME_CONSTANTS.SHOTGUN_PELLET_DAMAGE *
          (zone === 'head'
            ? GAME_CONSTANTS.SHOTGUN_HEADSHOT_MULTIPLIER
            : zone === 'limb'
              ? GAME_CONSTANTS.SHOTGUN_LIMB_MULTIPLIER
              : 1);
        const tid = res.hitTarget.type === 'player' ? res.hitTarget.entity.id : res.hitTarget.id;
        const existing = damageMap.get(tid);
        if (existing) {
          existing.dmg += pelletDmg;
          if (zone === 'head') {
            existing.headshot = true;
            existing.zone = 'head';
          } else if (existing.zone === 'limb' && zone === 'body') {
            existing.zone = 'body';
          }
        } else {
          damageMap.set(tid, {
            target: res.hitTarget,
            dmg: pelletDmg,
            zone,
            headshot: zone === 'head',
          });
        }
      }
    }

    // Louder blunderbuss shotgun blast panics an even wider crowd of nearby NPC crabs for 3s!
    this.npcManager.triggerPanicNear(shooter.x, shooter.z, GAME_CONSTANTS.PANIC_RADIUS_SHOTGUN, now);
    if (shooter.id !== '__warmup__') {
      this.wildlifeManager.scareNear(shooter.x, shooter.z, GAME_CONSTANTS.PANIC_RADIUS_SHOTGUN);
    }

    this.pendingEvents.push({
      type: 'shot',
      shooterId: shooter.id,
      weapon: 'shotgun',
      fromX: round2(ox),
      fromY: round2(oy),
      fromZ: round2(oz),
      toX: pellets[0].toX,
      toY: pellets[0].toY,
      toZ: pellets[0].toZ,
      pellets,
      hit: damageMap.size > 0,
    });

    for (const entry of damageMap.values()) {
      this.applyProjectileDamage(
        shooter, entry.target, Math.round(entry.dmg), 'shotgun', dx, dy, dz, now,
        entry.zone, entry.headshot
      );
    }
  }

  private castProjectileRay(
    shooterId: string,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    range: number
  ): {
    toX: number;
    toY: number;
    toZ: number;
    hitTarget: ProjectileTarget | null;
    zone: HitZone | null;
  } {
    let maxDist: number = range;
    const layout = getWorldLayout();
    for (const c of layout.colliders) {
      const hitDist = intersectRayCircleXZ(ox, oz, dx, dz, c.x, c.z, c.radius * 0.96);
      if (hitDist !== null && hitDist > 0.25 && hitDist < maxDist) {
        const hitY = oy + dy * hitDist;
        const groundAtHit = getTerrainHeight(ox + dx * hitDist, oz + dz * hitDist);
        if (hitY < groundAtHit + 3.6) {
          maxDist = hitDist;
        }
      }
    }

    for (let t = 1.4; t < maxDist; t += 1.1) {
      const rx = ox + dx * t;
      const ry = oy + dy * t;
      const rz = oz + dz * t;
      if (ry < getTerrainHeight(rx, rz) - 0.1) {
        maxDist = t;
        break;
      }
    }

    // Smoke clouds block line of sight: the ray dies at the cloud boundary,
    // whether the target is behind it or inside it. Knife is unaffected.
    // Burying your gun inside smoke is safe; shooting out of it is not.
    for (const cloud of this.smokeClouds) {
      const t = intersectRaySphere(
        ox, oy, oz, dx, dy, dz,
        cloud.x, cloud.y + 1.2, cloud.z, cloud.radius * 0.92
      );
      const shooterInsideCloud =
        Math.hypot(ox - cloud.x, oz - cloud.z) < cloud.radius * 0.92;
      if (shooterInsideCloud) {
        maxDist = Math.min(maxDist, 2.5);
      } else if (t !== null && t > 0.4 && t < maxDist) {
        // Shooter already inside the cloud: visibility is ~2.5 units, so
        // only point-blank shots land. Bury/knife inside smoke, don't snipe.
        maxDist = t;
      }
    }

    let closestT = maxDist;
    let hitTarget: ProjectileTarget | null = null;
    let hitZone: HitZone | null = null;

    // Hit zones approximated with sub-spheres in crab-local space (forward
    // is +Z local: eyes/claws at z~+0.44, body pivot y=0.52 in crabMesh).
    // Nearest sub-sphere along the ray wins, so a claw in front of the shell
    // takes the limb hit and a clean eye-line shot is a headshot.
    const zoneHit = (
      cx: number, cy: number, cz: number, rotY: number, scale: number, crouched: boolean
    ): { t: number; zone: HitZone } | null => {
      const fwdX = Math.sin(rotY);
      const fwdZ = Math.cos(rotY);
      const rightX = Math.cos(rotY);
      const rightZ = -Math.sin(rotY);
      const hScale = crouched ? 0.68 : 1; // cover crouch drops head/body
      const zones: Array<{ zone: HitZone; lx: number; ly: number; lz: number; r: number }> = [
        { zone: 'head', lx: 0, ly: 1.02, lz: 0.44, r: 0.26 }, // eyestalks only
        { zone: 'body', lx: 0, ly: 0.52, lz: 0, r: 0.92 },
        { zone: 'limb', lx: -0.66, ly: 0.56, lz: 0.44, r: 0.37 }, // left claw
        { zone: 'limb', lx: 0.66, ly: 0.56, lz: 0.44, r: 0.37 }, // right claw
        { zone: 'limb', lx: -0.88, ly: 0.3, lz: -0.05, r: 0.34 }, // left legs
        { zone: 'limb', lx: 0.88, ly: 0.3, lz: -0.05, r: 0.34 }, // right legs
      ];
      let best: { t: number; zone: HitZone } | null = null;
      let headT: number | null = null;
      let bodyT: number | null = null;
      for (const zn of zones) {
        const wx = cx + (rightX * zn.lx + fwdX * zn.lz) * scale;
        const wy = cy + zn.ly * hScale * scale;
        const wz = cz + (rightZ * zn.lx + fwdZ * zn.lz) * scale;
        const t = intersectRaySphere(ox, oy, oz, dx, dy, dz, wx, wy, wz, zn.r * scale);
        if (t !== null && t > 0.2) {
          if (zn.zone === 'head') headT = t;
          if (zn.zone === 'body') bodyT = t;
          if (best === null || t < best.t) best = { t, zone: zn.zone };
        }
      }
      // The big body sphere would otherwise swallow eye-line shots a hair
      // before the head sphere: a ray that reaches the head zone counts as
      // a headshot unless it clearly drilled through the shell first
      // (e.g. from behind, where body entry is well before head entry).
      if (headT !== null && (bodyT === null || headT <= bodyT + 0.4 * scale)) {
        return { t: Math.min(headT, bodyT ?? headT), zone: 'head' };
      }
      if (best) return best;
      // Aim magnetism: a clean miss that grazes within AIM_MAGNET_MARGIN
      // of the body sphere at close range counts as a limb hit. Forgives
      // near-misses only; occlusion caps (closestT) still apply caller-side.
      const bodyR = 0.92 * scale;
      const bcx = cx - ox;
      const bcy = cy + 0.52 * hScale * scale - oy;
      const bcz = cz - oz;
      const tca = bcx * dx + bcy * dy + bcz * dz;
      if (tca > 0.2 && tca < GAME_CONSTANTS.AIM_MAGNET_RANGE) {
        const d2 = bcx * bcx + bcy * bcy + bcz * bcz - tca * tca;
        const margin = Math.sqrt(Math.max(0, d2)) - bodyR;
        if (margin > 0 && margin <= GAME_CONSTANTS.AIM_MAGNET_MARGIN) {
          return { t: tca, zone: 'limb' };
        }
      }
      return null;
    };

    for (const other of this.playersById.values()) {
      if (!other.joined || !other.alive || other.id === shooterId || other.state === 'burrowed') continue;
      const hit = zoneHit(other.x, other.y, other.z, other.rotY, other.scale, other.state === 'cover');
      if (hit && hit.t < closestT) {
        // Dodge-Roll invulnerability frames (i-frames)!
        if (other.state === 'roll') {
          this.pendingEvents.push({
            type: 'dodge',
            crabId: other.id,
            x: round2(other.x),
            y: round2(other.y),
            z: round2(other.z),
          });
          continue;
        }
        closestT = hit.t;
        hitTarget = { type: 'player', entity: other };
        hitZone = hit.zone;
      }
    }

    for (const npc of this.npcManager.npcs.values()) {
      if (npc.state === 'dead') continue;
      const hit = zoneHit(npc.x, npc.y, npc.z, npc.rotY, npc.scale, false);
      if (hit && hit.t < closestT) {
        closestT = hit.t;
        hitTarget = { type: 'npc', id: npc.id };
        hitZone = hit.zone;
      }
    }

    // Animals (parrots + predator seagulls): single hit sphere, 1 HP.
    // Nearest hit wins, so a bird in front of a crab takes the bullet
    // (and the karma). Colliders/terrain/smoke above already cap range.
    for (const t of this.parrotManager.getTargets()) {
      const hitT = intersectRaySphere(
        ox, oy, oz, dx, dy, dz, t.x, t.y, t.z, GAME_CONSTANTS.PARROT_HIT_RADIUS
      );
      if (hitT !== null && hitT > 0.2 && hitT < closestT) {
        closestT = hitT;
        hitTarget = { type: 'animal', kind: 'parrot', id: t.id };
        hitZone = 'body';
      }
    }
    for (const g of this.seagulls) {
      const hitT = intersectRaySphere(
        ox, oy, oz, dx, dy, dz, g.x, g.y, g.z, GAME_CONSTANTS.SEAGULL_HIT_RADIUS
      );
      if (hitT !== null && hitT > 0.2 && hitT < closestT) {
        closestT = hitT;
        hitTarget = { type: 'animal', kind: 'seagull', id: g.id };
        hitZone = 'body';
      }
    }
    if (shooterId !== '__warmup__') {
      for (const a of this.wildlifeManager.animals.values()) {
        if (!a.alive) continue;
        const def = ANIMAL_DEFS[a.kind];
        const hitT = intersectRaySphere(
          ox, oy, oz, dx, dy, dz, a.x, a.y + def.hitHeight, a.z, def.hitRadius
        );
        if (hitT !== null && hitT > 0.2 && hitT < closestT) {
          closestT = hitT;
          hitTarget = { type: 'animal', kind: a.kind, id: a.id };
          hitZone = 'body';
        }
      }
    }

    return {
      toX: ox + dx * closestT,
      toY: oy + dy * closestT,
      toZ: oz + dz * closestT,
      hitTarget,
      zone: hitZone,
    };
  }

  private applyProjectileDamage(
    shooter: PlayerEntity,
    hitTarget: ProjectileTarget,
    dmg: number,
    weapon: 'pistol' | 'shotgun' | 'sniper' | 'm16' | 'silenced',
    dx: number,
    dy: number,
    dz: number,
    now: number,
    zone: HitZone = 'body',
    headshot: boolean = zone === 'head'
  ): void {
    if (hitTarget.type === 'animal') {
      // 1 HP: any pellet/bullet kills; extra pellets find it gone.
      this.killAnimal(shooter, hitTarget.kind, hitTarget.id, weapon, dmg, dx, dy, dz, now);
    } else if (hitTarget.type === 'player') {
      this.damagePlayer(
        hitTarget.entity, dmg, shooter.id, shooter.name, weapon, dx, dy, dz, now, shooter,
        zone, headshot, weapon === 'sniper' // sniper pierces armor
      );
    } else {
      const res = this.npcManager.damageNpc(hitTarget.id, dmg, now, shooter.x, shooter.z);
      if (res) {
        this.pendingEvents.push({
          type: 'hit',
          victimId: res.npc.id,
          victimIsPlayer: false,
          attackerId: shooter.id,
          weapon,
          damage: dmg,
          hpRemaining: Math.round(res.npc.hp),
          x: round2(res.npc.x),
          y: round2(res.npc.y),
          z: round2(res.npc.z),
          zone,
          headshot,
          dirX: round2(dx),
          dirY: round2(dy),
          dirZ: round2(dz),
        });
        if (res.killed) {
          const golden = !!res.npc.golden;
          const award = this.creditNpcKill(shooter, res.npc, headshot, now);
          this.pendingEvents.push({
            type: 'kill',
            victimId: res.npc.id,
            victimIsPlayer: false,
            victimName: res.npc.coffee ? 'Monday Crab' : undefined,
            coffee: !!res.npc.coffee,
            victimScale: round2(res.npc.scale),
            killerId: shooter.id,
            killerName: shooter.name,
            weapon,
            headshot,
            points: award.points,
            streak: award.streak,
            golden,
            x: round2(res.npc.x),
            y: round2(res.npc.y),
            z: round2(res.npc.z),
            dirX: round2(dx),
            dirY: round2(dy),
            dirZ: round2(dz),
          });
          if (golden) this.onGoldenKilled(now);
        }
      }
    }
  }

  private handleKnife(attacker: PlayerEntity, rawDx: number, rawDz: number, now: number): void {
    if (this.roundPhase !== 'playing') return;
    if (this.isChanneling(attacker) || now < attacker.burrowUntil) return;
    if (now - attacker.lastKnifeAt < GAME_CONSTANTS.KNIFE_COOLDOWN_MS) return;

    const len = Math.hypot(rawDx, rawDz);
    const dx = len > 0.001 ? rawDx / len : Math.sin(attacker.rotY);
    const dz = len > 0.001 ? rawDz / len : Math.cos(attacker.rotY);

    attacker.lastKnifeAt = now;
    attacker.emoteType = null;
    attacker.rotY = Math.atan2(dx, dz);
    attacker.state = 'knife_slash';
    attacker.knifeVisibleUntil = now + GAME_CONSTANTS.KNIFE_SHOW_MS;

    if (attacker.weapon === 'hidden') {
      attacker.weapon = 'knife';
    }

    this.pendingEvents.push({
      type: 'slash',
      attackerId: attacker.id,
      x: round2(attacker.x),
      y: round2(attacker.y),
      z: round2(attacker.z),
      rotY: round2(attacker.rotY),
    });

    const maxRange = GAME_CONSTANTS.KNIFE_RANGE + attacker.scale * 0.4;
    let bestDist = maxRange;
    let bestTarget: ProjectileTarget | null = null;

    const layout = getWorldLayout();
    const isBlockedByRock = (tx: number, tz: number): boolean => {
      const segDx = tx - attacker.x;
      const segDz = tz - attacker.z;
      const segLen = Math.hypot(segDx, segDz);
      if (segLen < 0.05) return false;
      const ndx = segDx / segLen;
      const ndz = segDz / segLen;
      for (const c of layout.colliders) {
        const hitDist = intersectRayCircleXZ(attacker.x, attacker.z, ndx, ndz, c.x, c.z, c.radius * 0.9);
        if (hitDist !== null && hitDist > 0.1 && hitDist < segLen) return true;
      }
      return false;
    };

    for (const other of this.playersById.values()) {
      if (!other.joined || !other.alive || other.id === attacker.id || other.state === 'burrowed') continue;
      const vx = other.x - attacker.x;
      const vz = other.z - attacker.z;
      const dist = Math.hypot(vx, vz);
      if (dist > maxRange || Math.abs(other.y - attacker.y) > 2.2) continue;
      const dot = dist < 0.01 ? 1 : (vx * dx + vz * dz) / dist;
      if (dot >= GAME_CONSTANTS.KNIFE_ARC_DOT && dist < bestDist) {
        if (isBlockedByRock(other.x, other.z)) continue;
        if (other.state === 'roll') {
          this.pendingEvents.push({
            type: 'dodge',
            crabId: other.id,
            x: round2(other.x),
            y: round2(other.y),
            z: round2(other.z),
          });
          continue;
        }
        bestDist = dist;
        bestTarget = { type: 'player', entity: other };
      }
    }

    {
      for (const npc of this.npcManager.npcs.values()) {
        if (npc.state === 'dead') continue;
        const vx = npc.x - attacker.x;
        const vz = npc.z - attacker.z;
        const dist = Math.hypot(vx, vz);
        if (dist > maxRange || Math.abs(npc.y - attacker.y) > 2.2) continue;
        const dot = dist < 0.01 ? 1 : (vx * dx + vz * dz) / dist;
        if (dot >= GAME_CONSTANTS.KNIFE_ARC_DOT && dist < bestDist) {
          bestDist = dist;
          bestTarget = { type: 'npc', id: npc.id };
        }
      }
    }

    // Animals in knife reach (orbiting parrot, low diving seagull, ground wildlife):
    const animalCandidates: Array<{ kind: 'parrot' | 'seagull' | AnimalKind; id: string; x: number; y: number; z: number }> = [
      ...this.parrotManager.getTargets().map((t) => ({ kind: 'parrot' as const, ...t })),
      ...this.seagulls.map((g) => ({ kind: 'seagull' as const, id: g.id, x: g.x, y: g.y, z: g.z })),
      ...Array.from(this.wildlifeManager.animals.values())
        .filter((a) => a.alive)
        .map((a) => ({ kind: a.kind, id: a.id, x: a.x, y: a.y, z: a.z })),
    ];
    for (const t of animalCandidates) {
      const vx = t.x - attacker.x;
      const vz = t.z - attacker.z;
      const dist = Math.hypot(vx, vz);
      if (dist > maxRange || Math.abs(t.y - attacker.y) > 3.2) continue;
      const dot = dist < 0.01 ? 1 : (vx * dx + vz * dz) / dist;
      if (dot >= GAME_CONSTANTS.KNIFE_ARC_DOT && dist < bestDist) {
        if (isBlockedByRock(t.x, t.z)) continue;
        bestDist = dist;
        bestTarget = { type: 'animal', kind: t.kind, id: t.id };
      }
    }

    if (bestTarget) {
      // Knife deals 34 damage -> 3 hits to kill a crab (animals: 1 HP)!
      const dmg = GAME_CONSTANTS.KNIFE_DAMAGE;
      if (bestTarget.type === 'animal') {
        this.killAnimal(attacker, bestTarget.kind, bestTarget.id, 'knife', dmg, dx, 0.25, dz, now);
      } else if (bestTarget.type === 'player') {
        this.damagePlayer(
          bestTarget.entity,
          dmg,
          attacker.id,
          attacker.name,
          'knife',
          dx,
          0.25,
          dz,
          now,
          attacker
        );
      } else {
        const res = this.npcManager.damageNpc(bestTarget.id, dmg, now, attacker.x, attacker.z);
        if (res) {
          this.pendingEvents.push({
            type: 'hit',
            victimId: res.npc.id,
            victimIsPlayer: false,
            attackerId: attacker.id,
            weapon: 'knife',
            damage: dmg,
            hpRemaining: Math.round(res.npc.hp),
            x: round2(res.npc.x),
            y: round2(res.npc.y),
            z: round2(res.npc.z),
            dirX: round2(dx),
            dirY: 0.25,
            dirZ: round2(dz),
          });
          if (res.killed) {
            const golden = !!res.npc.golden;
            const award = this.creditNpcKill(attacker, res.npc, false, now);
            this.pendingEvents.push({
              type: 'kill',
              victimId: res.npc.id,
              victimIsPlayer: false,
              victimName: res.npc.coffee ? 'Monday Crab' : undefined,
              coffee: !!res.npc.coffee,
              victimScale: round2(res.npc.scale),
              killerId: attacker.id,
              killerName: attacker.name,
              weapon: 'knife',
              points: award.points,
              streak: award.streak,
              golden,
              x: round2(res.npc.x),
              y: round2(res.npc.y),
              z: round2(res.npc.z),
              dirX: round2(dx),
              dirY: 0.25,
              dirZ: round2(dz),
            });
            if (golden) this.onGoldenKilled(now);
          }
        }
      }
    }
  }

  private damagePlayer(
    victim: PlayerEntity,
    damage: number,
    attackerId: string,
    attackerName: string,
    weapon: 'pistol' | 'shotgun' | 'knife' | 'seagull' | 'coconut' | 'kraken' | 'volcano' | 'sniper' | 'm16' | 'silenced',
    dirX: number,
    dirY: number,
    dirZ: number,
    now: number,
    killerPlayer?: PlayerEntity,
    zone?: HitZone,
    headshot?: boolean,
    bypassArmor = false
  ): void {
    if (!victim.alive) return;
    // Cinematic-join spawn protection: the drop cannot be farmed.
    if (now < victim.spawnProtectionUntil) return;
    this.cancelSmokeChannel(victim); // getting shot interrupts smoking
    if (victim.supplyStartAt !== null) {
      victim.supplyStartAt = null; // damage interrupts unpacking
      if (victim.state === 'loot_box') victim.state = 'idle';
    }
    // Armor pool absorbs first (100 HP + 50 armor = 150% effective).
    // Bypass: sniper, kraken, volcano direct, coconut lethal core
    // (callers pass bypassArmor). Everything else chews armor first.
    const absorbed = applyArmor(victim.hp, victim.armor, damage, bypassArmor);
    victim.hp = absorbed.hp;
    victim.armor = absorbed.armor;
    victim.lastDamagedAt = now;

    this.pendingEvents.push({
      type: 'hit',
      victimId: victim.id,
      victimIsPlayer: true,
      attackerId,
      weapon,
      damage,
      hpRemaining: Math.round(victim.hp),
      armorDamage: absorbed.armorDamage,
      armorRemaining: Math.round(victim.armor),
      x: round2(victim.x),
      y: round2(victim.y),
      z: round2(victim.z),
      zone,
      headshot,
      dirX: round2(dirX),
      dirY: round2(dirY),
      dirZ: round2(dirZ),
    });

    if (victim.hp <= 0) {
      victim.alive = false;
      victim.state = 'dead';
      victim.weapon = 'hidden';
      victim.buryStartAt = null;
      victim.lootStartAt = null;
      victim.lootBoxId = null;
      victim.smokeStartAt = null;
      victim.smokePackId = null;
      victim.smokeBuffUntil = 0;
      victim.supplyStartAt = null;
      victim.armor = 0;
      victim.coconutCookStartedAt = null; // lit bomb is lost with the crab
      victim.reloadStartAt = null;
      victim.respawnAt = now + GAME_CONSTANTS.RESPAWN_DELAY_MS;

      // Pause (do not reset) the killstreak chain window while dead; it
      // resumes on respawn. See spawnPlayer.
      victim.streakPausedRemainingMs = Math.max(0, victim.streakExpiresAt - now);
      victim.streakExpiresAt = 0;
      const victimWasDevil = victim.isDevil;
      // Death cleanses: devil form and karma end here, bounty paid once.
      victim.isDevil = false;
      victim.karma = 0;
      victim.konamiShades = false;
      victim.saluteUntil = 0;
      if (victim.toiletPending) {
        // Died on the throne before the flush: throne is free again.
        victim.toiletPending = false;
        victim.sitUntil = 0;
        this.toiletClaimed = false;
      }
      this.noteCorpse(victim.x, victim.y, victim.z, now);
      const award = killerPlayer
        ? this.awardKill(
            killerPlayer, true, false, !!headshot, victim.x, victim.z, now,
            victimWasDevil && killerPlayer.id !== victim.id
          )
        : null;

      this.pendingEvents.push({
        type: 'kill',
        victimId: victim.id,
        victimIsPlayer: true,
        victimName: victim.name,
        victimScale: round2(victim.scale),
        killerId: attackerId,
        killerName: attackerName,
        weapon,
        headshot,
        points: award?.points,
        streak: award?.streak,
        devilBounty: victimWasDevil && !!killerPlayer && killerPlayer.id !== victim.id,
        x: round2(victim.x),
        y: round2(victim.y),
        z: round2(victim.z),
        dirX: round2(dirX),
        dirY: round2(dirY),
        dirZ: round2(dirZ),
      });
    }
  }

  /**
   * Predator Seagulls: dive every 5.5-9.5s. Base 1-in-7 chance to target a
   * real player (+2.5% per extra alive player, cap 40%); otherwise an NPC.
   * Player lock-on homes for the whole dive: only burrowing under sand or
   * a roll started within 350ms of impact escapes. A strike leaves a
   * full-HP player at 10 HP and kills a wounded one.
   */
  private updatePredatorSeagulls(now: number): void {
    if (now >= this.nextSeagullAt && this.seagulls.length < 2) {
      this.spawnPredatorSeagull(now);
      let interval =
        GAME_CONSTANTS.SEAGULL_MIN_INTERVAL_MS +
        Math.random() *
          (GAME_CONSTANTS.SEAGULL_MAX_INTERVAL_MS - GAME_CONSTANTS.SEAGULL_MIN_INTERVAL_MS);
      if (this.mutator === 'seagull_storm') interval /= 2;
      if (this.isFinalMinute(now)) interval *= GAME_CONSTANTS.FINAL_MINUTE_SEAGULL_INTERVAL_MULTIPLIER;
      this.nextSeagullAt = now + interval;
    }

    for (let i = this.seagulls.length - 1; i >= 0; i--) {
      const g = this.seagulls[i];

      if (g.phase === 'dive') {
        const t = Math.min(1, (now - g.phaseStartedAt) / GAME_CONSTANTS.SEAGULL_DIVE_MS);

        // Lock-on homing: track the target's CURRENT position for the
        // entire dive. Movement, cover and smoke cannot shake a locked
        // seagull; only burrowing or a perfectly timed roll escapes.
        {
          if (g.targetIsPlayer) {
            const p = this.playersById.get(g.targetId);
            if (p && p.alive) {
              g.targetX = p.x;
              g.targetY = p.y + 0.5;
              g.targetZ = p.z;
            }
          } else {
            const npc = this.npcManager.npcs.get(g.targetId);
            if (npc && npc.state !== 'dead') {
              g.targetX = npc.x;
              g.targetY = npc.y + 0.5;
              g.targetZ = npc.z;
            }
          }
        }

        // Swooping curved dive arc
        const ease = t * t * (3 - 2 * t);
        const prevX = g.x;
        const prevY = g.y;
        const prevZ = g.z;

        g.x = g.startX + (g.targetX - g.startX) * ease;
        g.z = g.startZ + (g.targetZ - g.startZ) * ease;
        g.y = g.startY + (g.targetY - g.startY) * Math.pow(t, 1.35);

        const dx = g.x - prevX;
        const dy = g.y - prevY;
        const dz = g.z - prevZ;
        if (Math.hypot(dx, dz) > 0.001) {
          g.rotY = Math.atan2(dx, dz);
          g.pitch = Math.atan2(-dy, Math.hypot(dx, dz));
        }

        if (t >= 1) {
          // STRIKE!
          let dodgedByBurrow = false;
          const strikeDirX = Math.sin(g.rotY);
          const strikeDirZ = Math.cos(g.rotY);

          if (g.targetIsPlayer) {
            const p = this.playersById.get(g.targetId);
            if (p && p.alive) {
              if (now < p.burrowUntil) {
                // Player hid under the sand in time! Safe from the seagull — pop back up right after it passes!
                dodgedByBurrow = true;
                p.burrowUntil = Math.min(p.burrowUntil, now + GAME_CONSTANTS.BURROW_POST_SEAGULL_MS);
              } else if (p.state === 'roll' && seagullRollDodges(p.rollStartedAt, now)) {
                // Perfectly timed dodge-roll (started within 350ms of
                // impact) evaded the homing strike!
                dodgedByBurrow = true;
                this.pendingEvents.push({
                  type: 'dodge',
                  crabId: p.id,
                  x: round2(p.x),
                  y: round2(p.y),
                  z: round2(p.z),
                });
              } else {
                // Homing lock-on connects regardless of how far the player
                // ran or what cover/smoke they hid behind. Snap the strike
                // point to the player so feathers/feedback land on them.
                g.targetX = p.x;
                g.targetY = p.y + 0.5;
                g.targetZ = p.z;
                // Full HP -> left at 10 HP; below 100 HP -> dead.
                const dmg = seagullStrikeDamage(p.hp, p.maxHp, p.armor);
                this.damagePlayer(
                  p, dmg, g.id, 'Wild Seagull', 'seagull',
                  strikeDirX, 0.65, strikeDirZ, now
                );
              }
            }
          } else {
            const killed = this.npcManager.killNpc(g.targetId, now);
            if (killed) {
              this.noteCorpse(killed.x, killed.y, killed.z, now);
              this.pendingEvents.push({
                type: 'kill',
                victimId: killed.id,
                victimIsPlayer: false,
                victimName: killed.coffee ? 'Monday Crab' : undefined,
                coffee: !!killed.coffee,
                victimScale: round2(killed.scale),
                killerId: g.id,
                killerName: 'Wild Seagull',
                weapon: 'seagull',
                x: round2(killed.x),
                y: round2(killed.y),
                z: round2(killed.z),
                dirX: round2(strikeDirX),
                dirY: 0.75,
                dirZ: round2(strikeDirZ),
              });
            }
          }

          this.pendingEvents.push({
            type: 'seagull_swoop',
            x: round2(g.targetX),
            y: round2(g.targetY),
            z: round2(g.targetZ),
            targetId: g.targetId,
            isStrike: true,
            dodged: dodgedByBurrow,
          });

          g.phase = 'escape';
          g.phaseStartedAt = now;
        }
      } else {
        // Pull up & climb back out over the sea!
        const t = Math.min(1, (now - g.phaseStartedAt) / GAME_CONSTANTS.SEAGULL_ESCAPE_MS);
        const prevX = g.x;
        const prevY = g.y;
        const prevZ = g.z;

        g.x = g.targetX + (g.exitX - g.targetX) * t;
        g.z = g.targetZ + (g.exitZ - g.targetZ) * t;
        g.y = g.targetY + (g.exitY - g.targetY) * Math.pow(t, 0.75);

        const dx = g.x - prevX;
        const dy = g.y - prevY;
        const dz = g.z - prevZ;
        if (Math.hypot(dx, dz) > 0.001) {
          g.rotY = Math.atan2(dx, dz);
          g.pitch = Math.atan2(-dy, Math.hypot(dx, dz));
        }

        if (t >= 1) {
          this.seagulls.splice(i, 1);
        }
      }
    }
  }

  private spawnPredatorSeagull(now: number): void {
    const alivePlayers = Array.from(this.playersById.values()).filter(
      (p) => p.joined && p.alive && now >= p.spawnProtectionUntil
    );
    const devilPlayers = alivePlayers.filter((pl) => pl.isDevil);
    const playerChance = Math.min(
      GAME_CONSTANTS.SEAGULL_PLAYER_CHANCE_MAX,
      (this.mutator === 'seagull_storm'
        ? GAME_CONSTANTS.SEAGULL_PLAYER_CHANCE * 2
        : GAME_CONSTANTS.SEAGULL_PLAYER_CHANCE) +
        Math.max(0, alivePlayers.length - 1) *
          GAME_CONSTANTS.SEAGULL_PLAYER_CHANCE_PER_EXTRA_PLAYER
    );
    const attackPlayer = alivePlayers.length > 0 && Math.random() < playerChance;

    let targetId: string;
    let targetX: number;
    let targetY: number;
    let targetZ: number;
    let targetIsPlayer = false;

    if (attackPlayer) {
      // Seagulls prefer the devil: island justice.
      const pool =
        devilPlayers.length > 0 && Math.random() < 0.75 ? devilPlayers : alivePlayers;
      const p = pool[Math.floor(Math.random() * pool.length)];
      targetId = p.id;
      targetX = p.x;
      targetY = p.y + 0.5;
      targetZ = p.z;
      targetIsPlayer = true;
    } else {
      const npc = this.npcManager.getRandomAliveNpc();
      if (!npc) return;
      targetId = npc.id;
      targetX = npc.x;
      targetY = npc.y + 0.5;
      targetZ = npc.z;
    }

    const approachAngle = Math.random() * Math.PI * 2;
    const startX = targetX + Math.cos(approachAngle) * 44;
    const startZ = targetZ + Math.sin(approachAngle) * 44;
    const startY = 30;

    const exitX = targetX - Math.cos(approachAngle) * 55;
    const exitZ = targetZ - Math.sin(approachAngle) * 55;
    const exitY = 34;

    const id = 'g_' + Math.random().toString(36).slice(2, 8);
    this.seagulls.push({
      id,
      targetId,
      targetIsPlayer,
      phase: 'dive',
      phaseStartedAt: now,
      startX,
      startY,
      startZ,
      targetX,
      targetY,
      targetZ,
      exitX,
      exitY,
      exitZ,
      x: startX,
      y: startY,
      z: startZ,
      rotY: Math.atan2(targetX - startX, targetZ - startZ),
      pitch: 0.45,
    });

    this.pendingEvents.push({
      type: 'seagull_swoop',
      x: round2(targetX),
      y: round2(targetY),
      z: round2(targetZ),
      targetId,
      isStrike: false,
    });
  }


  // ---- Arcade: rounds + King Crab ---------------------------------------

  private updateRounds(now: number): void {
    if (this.getJoinedPlayerCount() === 0) {
      // Empty island: hold the clock so the next player gets a full round.
      if (this.roundPhase === 'playing') {
        this.roundEndsAt = now + envMs('ROUND_MS', GAME_CONSTANTS.ROUND_MS);
      }
      return;
    }
    if (
      this.isFinalMinute(now) &&
      this.finalMinuteAnnouncedRound !== this.roundNumber
    ) {
      this.finalMinuteAnnouncedRound = this.roundNumber;
      this.pendingEvents.push({ type: 'final_minute', roundNumber: this.roundNumber });
      // Angry skies + guaranteed golden crab for the crescendo.
      this.nextSeagullAt = Math.min(this.nextSeagullAt, now + 1200);
      if (!this.goldenNpcId) this.spawnGoldenNow(now);
    }
    if (now < this.roundEndsAt) return;
    if (this.roundPhase === 'playing') this.endRound(now);
    else this.startRound(now);
  }

  private endRound(now: number): void {
    const standings = this.getStandings();
    const winner = standings.length > 0 && standings[0].score > 0 ? standings[0] : null;
    this.kingId = winner ? winner.id : null;
    this.pendingEvents.push({
      type: 'round_end',
      roundNumber: this.roundNumber,
      winnerId: winner?.id ?? null,
      winnerName: winner?.name ?? null,
      standings: standings.slice(0, 5),
    });
    this.roundPhase = 'intermission';
    this.roundEndsAt = now + envMs('INTERMISSION_MS', GAME_CONSTANTS.INTERMISSION_MS);
    // Celebration state: everyone alive, throwables/clouds cleared.
    this.projectiles = [];
    this.smokeClouds = [];
    // Volcano calms down for the podium; next eruption rescheduled.
    this.volcanoPhase = 'idle';
    this.volcanoRocks = [];
    this.scheduleNextVolcano(now);
    this.raveUntil = 0;
    this.npcManager.setRaving(false, now);
    for (const player of this.playersById.values()) {
      player.coconutCookStartedAt = null; // lit bombs fizzle at round end
      player.supplyStartAt = null;
    }
    for (const player of this.playersById.values()) {
      if (player.joined && !player.alive) this.spawnPlayer(player);
    }
  }

  private startRound(now: number): void {
    // Daily mutator rolls over at the first round after UTC midnight
    // (02:00 Israel time), never mid-round. Env/?mutator= locks win.
    if (!this.mutatorLocked) this.mutator = dailyMutator();
    this.roundNumber += 1;
    this.roundPhase = 'playing';
    // Meme eggs reset per round: throne free, respects zeroed,
    // coffee crab clocks back in, corpses cleared, rave over.
    this.toiletClaimed = false;
    this.corpses = [];
    this.raveUntil = 0;
    this.npcManager.setRaving(false, now);
    this.npcManager.resetCoffeeCrab(now);
    this.roundEndsAt = now + envMs('ROUND_MS', GAME_CONSTANTS.ROUND_MS);
    this.scheduleSupplyDrop(now);
    for (const player of this.playersById.values()) {
      if (!player.joined) continue;
      player.score = 0;
      player.playerKills = 0;
      player.npcKills = 0;
      player.respects = 0;
      player.scoreReachedAt = now;
      player.streak = 0;
      player.headshotStreak = 0;
      player.streakExpiresAt = 0;
      player.streakPausedRemainingMs = 0;
      this.spawnPlayer(player); // resets smoke bombs to 0 with everything else
    }
    const king = this.kingId ? this.playersById.get(this.kingId) : undefined;
    if (!king || !king.joined) this.kingId = null;
    this.pendingEvents.push({
      type: 'round_start',
      roundNumber: this.roundNumber,
      mutator: this.mutator,
      kingId: this.kingId,
      kingName: king?.name ?? null,
    });
  }

  /** All joined players, ranked; ties broken by kills then who got there first. */
  private getStandings(): LeaderboardEntry[] {
    const players = Array.from(this.playersById.values()).filter((pl) => pl.joined);
    players.sort(
      (a, b) =>
        b.score - a.score ||
        b.playerKills - a.playerKills ||
        a.scoreReachedAt - b.scoreReachedAt
    );
    return players.map((pl) => ({
      id: pl.id, name: pl.name, playerKills: pl.playerKills,
      npcKills: pl.npcKills, score: pl.score, alive: pl.alive,
      respects: pl.respects, crabClass: pl.crabClass,
    }));
  }

  private spawnGoldenNow(now: number): void {
    if (this.goldenNpcId) return;
    const npc = this.npcManager.spawnGolden();
    this.goldenNpcId = npc.id;
    this.goldenUntil = now + GAME_CONSTANTS.GOLDEN_LIFETIME_MS;
    this.pendingEvents.push({
      type: 'golden_spawn', x: round2(npc.x), y: round2(npc.y), z: round2(npc.z),
    });
  }

  private updateGolden(now: number): void {
    if (this.goldenNpcId) {
      const npc = this.npcManager.npcs.get(this.goldenNpcId);
      if (!npc || npc.state === 'dead') {
        // Killed by a seagull or already cleaned up.
        if (npc) this.npcManager.removeGolden(this.goldenNpcId);
        this.goldenNpcId = null;
        this.scheduleNextGolden(now);
      } else if (now >= this.goldenUntil) {
        this.npcManager.removeGolden(this.goldenNpcId);
        this.goldenNpcId = null;
        this.scheduleNextGolden(now);
      }
      return;
    }
    if (now >= this.nextGoldenAt && this.getJoinedPlayerCount() > 0) {
      this.spawnGoldenNow(now);
    }
  }


  // ---- Easter egg: the Kraken -------------------------------------------
  // Entering the water rolls a random 2-5s reaction threshold (re-rolled
  // per entry; leaving resets). Bubbles churn around the player while the
  // timer runs, intensifying near the threshold. Then a 0.4s warning and a
  // fast slap: INSTANT KILL if still in the water, corpse flung to shore.
  // Reaching sand before the slap dodges it. Per-player + global cooldowns
  // keep it a joke, not a farming mechanic.

  private updateKraken(now: number): void {
    if (this.pendingKraken && now >= this.pendingKraken.strikeAt) {
      const pending = this.pendingKraken;
      this.pendingKraken = null;
      const victim = this.playersById.get(pending.playerId);
      const stillInWater =
        victim?.joined && victim.alive &&
        getTerrainHeight(victim.x, victim.z) < GAME_CONSTANTS.KRAKEN_DEPTH;
      // Knockback toward shore: follow the terrain-height gradient uphill,
      // falling back to island center on flat seabed.
      const gx =
        getTerrainHeight(pending.x + 3, pending.z) - getTerrainHeight(pending.x - 3, pending.z);
      const gz =
        getTerrainHeight(pending.x, pending.z + 3) - getTerrainHeight(pending.x, pending.z - 3);
      let dirX = gx;
      let dirZ = gz;
      if (Math.hypot(dirX, dirZ) < 0.05) {
        dirX = -pending.x;
        dirZ = -pending.z;
      }
      const len = Math.hypot(dirX, dirZ) || 1;
      dirX /= len;
      dirZ /= len;
      this.pendingEvents.push({
        type: 'kraken_strike', targetId: pending.playerId,
        x: round2(pending.x), z: round2(pending.z),
        hit: !!stillInWater,
        knockDirX: round2(dirX), knockDirZ: round2(dirZ),
        knockPower: GAME_CONSTANTS.KRAKEN_KNOCKBACK,
      });
      if (stillInWater && victim) {
        victim.waterSince = null;
        // Instant kill regardless of HP; knockback flings the corpse ashore.
        this.damagePlayer(
          victim, victim.maxHp + GAME_CONSTANTS.ARMOR_MAX, 'kraken', 'The Kraken', 'kraken',
          dirX, 0.7, dirZ, now, undefined, undefined, false, true // kraken ignores armor
        );
      }
    }

    if (this.roundPhase !== 'playing') return;

    // Bubbling tell: churn around anyone whose kraken timer is running,
    // intensifying as elapsed time approaches their rolled threshold.
    for (const player of this.playersById.values()) {
      if (!player.joined || !player.alive || player.waterSince === null) continue;
      if (now < player.krakenCooldownUntil) continue;
      if (now - player.lastKrakenBubbleAt < GAME_CONSTANTS.KRAKEN_BUBBLE_INTERVAL_MS) continue;
      player.lastKrakenBubbleAt = now;
      this.pendingEvents.push({
        type: 'kraken_bubbles', targetId: player.id,
        x: round2(player.x), z: round2(player.z),
        intensity: round2(Math.min(1, (now - player.waterSince) / player.krakenThresholdMs)),
      });
    }

    if (this.pendingKraken) return;
    if (now - this.lastKrakenAt < GAME_CONSTANTS.KRAKEN_GLOBAL_COOLDOWN_MS) return;
    for (const player of this.playersById.values()) {
      if (!player.joined || !player.alive) continue;
      if (player.waterSince === null) continue;
      if (now - player.waterSince < player.krakenThresholdMs) continue;
      if (now < player.krakenCooldownUntil) continue;
      player.krakenCooldownUntil = now + GAME_CONSTANTS.KRAKEN_PLAYER_COOLDOWN_MS;
      player.waterSince = null;
      this.lastKrakenAt = now;
      this.pendingKraken = {
        playerId: player.id,
        strikeAt: now + GAME_CONSTANTS.KRAKEN_WARN_MS,
        x: player.x,
        z: player.z,
      };
      this.pendingEvents.push({
        type: 'kraken_warn', targetId: player.id,
        x: round2(player.x), z: round2(player.z),
      });
      break;
    }
  }

  // ---- Volcano island event ---------------------------------------------
  // Random eruptions from the offshore volcano: 3s warning (rumble,
  // banner, crater glow), then 6-10 lava rocks arc onto the crab island.
  // Red markers show each impact zone; direct hit = instant death, near
  // = falloff damage + knockback + concussion, burrowed = safe. NPCs
  // stampede, parrots scatter. Never during intermission or empty island.

  private scheduleNextVolcano(now: number): void {
    const override = envMs('VOLCANO_INTERVAL_MS', 0);
    this.nextVolcanoAt =
      now +
      (override ||
        GAME_CONSTANTS.VOLCANO_INTERVAL_MIN_MS +
          Math.random() *
            (GAME_CONSTANTS.VOLCANO_INTERVAL_MAX_MS - GAME_CONSTANTS.VOLCANO_INTERVAL_MIN_MS));
  }

  private updateVolcano(dt: number, now: number): void {
    if (this.volcanoPhase === 'idle') {
      if (
        this.roundPhase === 'playing' &&
        this.getJoinedPlayerCount() > 0 &&
        now >= this.nextVolcanoAt
      ) {
        this.volcanoPhase = 'warning';
        this.volcanoPhaseEndsAt = now + GAME_CONSTANTS.VOLCANO_WARNING_MS;
        this.pendingEvents.push({
          type: 'volcano_warning',
          x: VOLCANO_ISLAND.x, y: VOLCANO_ISLAND.craterY, z: VOLCANO_ISLAND.z,
        });
        // The island feels it first: NPCs panic, parrots scatter.
        this.npcManager.triggerPanicNear(0, 0, 95, now);
        this.parrotManager.scatter(now, this.pendingEvents);
      }
      return;
    }

    if (this.volcanoPhase === 'warning') {
      if (now >= this.volcanoPhaseEndsAt) this.eruptVolcano(now);
      return;
    }

    // Erupting: integrate lava rocks until impact.
    for (let i = this.volcanoRocks.length - 1; i >= 0; i--) {
      const rock = this.volcanoRocks[i];
      if (now < rock.launchedAt) continue; // still in the crater
      rock.vy -= GAME_CONSTANTS.GRAVITY * dt;
      rock.x += rock.vx * dt;
      rock.y += rock.vy * dt;
      rock.z += rock.vz * dt;
      if (now >= rock.impactAt || rock.y <= rock.targetY) {
        this.volcanoRocks.splice(i, 1);
        this.volcanoRockImpact(rock.targetX, rock.targetY, rock.targetZ, now);
      }
    }
    if (this.volcanoRocks.length === 0 && now >= this.volcanoPhaseEndsAt) {
      this.volcanoPhase = 'idle';
      this.scheduleNextVolcano(now);
    }
  }

  private eruptVolcano(now: number): void {
    this.volcanoPhase = 'erupting';
    this.volcanoEruptionStartedAt = now;
    const count =
      GAME_CONSTANTS.VOLCANO_ROCK_COUNT_MIN +
      Math.floor(
        Math.random() *
          (GAME_CONSTANTS.VOLCANO_ROCK_COUNT_MAX - GAME_CONSTANTS.VOLCANO_ROCK_COUNT_MIN + 1)
      );
    const alivePlayers = Array.from(this.playersById.values()).filter(
      (pl) => pl.joined && pl.alive && now >= pl.spawnProtectionUntil
    );
    let lastImpactAt = now;
    for (let i = 0; i < count; i++) {
      // Half the rocks hunt near a player (dodgeable offset), half land
      // on random beach: spectacle everywhere, danger somewhere.
      let tx: number;
      let tz: number;
      if (alivePlayers.length > 0 && Math.random() < 0.55) {
        const victim = alivePlayers[Math.floor(Math.random() * alivePlayers.length)];
        const a = Math.random() * Math.PI * 2;
        const off = 3 + Math.random() * 13;
        tx = victim.x + Math.cos(a) * off;
        tz = victim.z + Math.sin(a) * off;
        if (getTerrainHeight(tx, tz) < -0.2) {
          const pos = findSafeBeachSpawn();
          tx = pos.x;
          tz = pos.z;
        }
      } else {
        const pos = findSafeBeachSpawn();
        tx = pos.x;
        tz = pos.z;
      }
      const ty = getTerrainHeight(tx, tz);
      const flightMs =
        GAME_CONSTANTS.VOLCANO_ROCK_FLIGHT_MIN_MS +
        Math.random() *
          (GAME_CONSTANTS.VOLCANO_ROCK_FLIGHT_MAX_MS - GAME_CONSTANTS.VOLCANO_ROCK_FLIGHT_MIN_MS);
      const flightSec = flightMs / 1000;
      // Stagger launches over ~1.2s so markers appear in a readable wave.
      const launchDelayMs = (i / count) * 1200;
      const ox = VOLCANO_ISLAND.x + (Math.random() - 0.5) * 5;
      const oy = VOLCANO_ISLAND.craterY + 1;
      const oz = VOLCANO_ISLAND.z + (Math.random() - 0.5) * 5;
      const g = GAME_CONSTANTS.GRAVITY;
      this.volcanoRocks.push({
        id: 'vr_' + Math.random().toString(36).slice(2, 8),
        x: ox, y: oy, z: oz,
        vx: (tx - ox) / flightSec,
        // y(t) = oy + vy*t - g*t^2/2, solved for y(flight) = ty.
        vy: (ty - oy) / flightSec + (g * flightSec) / 2,
        vz: (tz - oz) / flightSec,
        targetX: tx, targetY: ty, targetZ: tz,
        launchedAt: now + launchDelayMs,
        impactAt: now + launchDelayMs + flightMs,
      });
      lastImpactAt = Math.max(lastImpactAt, now + launchDelayMs + flightMs);
    }
    // Rocks with a launch delay sit in the crater until their moment;
    // the snapshot hides them until launched (flightRatio < 0).
    this.volcanoPhaseEndsAt = lastImpactAt + 1500;
    this.pendingEvents.push({
      type: 'volcano_eruption',
      x: VOLCANO_ISLAND.x, y: VOLCANO_ISLAND.craterY, z: VOLCANO_ISLAND.z,
      rockCount: count,
    });
    this.npcManager.triggerStampede(0, 0, 95, now);
    this.wildlifeManager.scareNear(0, 0, 95);
  }

  private volcanoRockImpact(x: number, y: number, z: number, now: number): void {
    const radius = GAME_CONSTANTS.VOLCANO_BLAST_RADIUS;
    this.pendingEvents.push({
      type: 'volcano_impact',
      x: round2(x), y: round2(y), z: round2(z),
      radius,
      concussionRadius: GAME_CONSTANTS.VOLCANO_CONCUSSION_RADIUS,
      concussionMs: GAME_CONSTANTS.CONCUSSION_MS,
    });
    this.npcManager.triggerStampede(x, z, radius + 10, now);
    this.wildlifeManager.scareNear(x, z, radius + 10);

    // Players: direct hit kills, near zone falloff, burrowed safe,
    // roll halves near damage only. See volcanoDamage in constants.
    for (const victim of Array.from(this.playersById.values())) {
      if (!victim.joined || !victim.alive || now < victim.burrowUntil) continue;
      const dx = victim.x - x;
      const dz = victim.z - z;
      const dist = Math.hypot(dx, dz);
      const dmg = volcanoDamage(dist, victim.state === 'roll');
      if (dmg <= 0) continue;
      const inv = dist > 0.01 ? 1 / dist : 0;
      this.damagePlayer(
        victim, dmg, 'volcano', 'Volcano Rock', 'volcano',
        dx * inv, 0.65, dz * inv, now, undefined, undefined, false,
        dist <= GAME_CONSTANTS.VOLCANO_DIRECT_RADIUS // direct hit pierces armor
      );
    }

    // NPCs + golden: same curve, no points, no karma for anyone.
    for (const npc of Array.from(this.npcManager.npcs.values())) {
      if (npc.state === 'dead') continue;
      const dx = npc.x - x;
      const dz = npc.z - z;
      const dist = Math.hypot(dx, dz);
      const dmg = volcanoDamage(dist, false);
      if (dmg <= 0) continue;
      const res = this.npcManager.damageNpc(npc.id, dmg, now, x, z);
      if (!res) continue;
      const inv = dist > 0.01 ? 1 / dist : 0;
      this.pendingEvents.push({
        type: 'hit', victimId: res.npc.id, victimIsPlayer: false,
        attackerId: 'volcano', weapon: 'volcano', damage: dmg,
        hpRemaining: Math.round(res.npc.hp),
        x: round2(res.npc.x), y: round2(res.npc.y), z: round2(res.npc.z),
        dirX: round2(dx * inv), dirY: 0.65, dirZ: round2(dz * inv),
      });
      if (res.killed) {
        const golden = !!res.npc.golden;
        this.noteCorpse(res.npc.x, res.npc.y, res.npc.z, now);
        this.pendingEvents.push({
          type: 'kill', victimId: res.npc.id, victimIsPlayer: false,
          victimName: res.npc.coffee ? 'Monday Crab' : undefined,
          coffee: !!res.npc.coffee,
          victimScale: round2(res.npc.scale), killerId: 'volcano',
          killerName: 'Volcano Rock', weapon: 'volcano', golden,
          x: round2(res.npc.x), y: round2(res.npc.y), z: round2(res.npc.z),
          dirX: round2(dx * inv), dirY: 0.65, dirZ: round2(dz * inv),
        });
        if (golden) this.onGoldenKilled(now);
      }
    }
  }

  private tick(dt: number, now: number): void {
    // Crab Rave expiry: music stops, NPCs remember fear.
    if (this.npcManager.isRaving() && now >= this.raveUntil) {
      this.npcManager.setRaving(false, now);
    }
    // Golden toilet flush completion: pay the Royal Flush.
    for (const player of this.playersById.values()) {
      if (player.toiletPending && player.alive && now >= player.sitUntil) {
        player.toiletPending = false;
        player.state = 'idle';
        const points = GAME_CONSTANTS.TOILET_POINTS * this.pointsMultiplier(now);
        player.score += points;
        player.scoreReachedAt = now;
        const toilet = getWorldLayout().goldenToilet;
        this.pendingEvents.push({
          type: 'royal_flush', crabId: player.id, name: player.name,
          x: round2(toilet.x), y: round2(toilet.y), z: round2(toilet.z),
          points,
        });
      }
    }
    const playerPositions = Array.from(this.playersById.values())
      .filter((pl) => pl.joined && pl.alive)
      .map((pl) => ({ x: pl.x, z: pl.z }));
    const devilPositions = Array.from(this.playersById.values())
      .filter((pl) => pl.joined && pl.alive && pl.isDevil)
      .map((pl) => ({ x: pl.x, z: pl.z }));
    this.npcManager.update(dt, now, playerPositions, devilPositions);
    this.wildlifeManager.update(dt, now);
    this.parrotManager.update(
      dt,
      now,
      Array.from(this.playersById.values())
        .filter((pl) => pl.joined)
        .map((pl) => ({
          id: pl.id,
          x: pl.x,
          y: pl.y,
          z: pl.z,
          alive: pl.alive,
          // Any exposed firearm snitches; silenced pistol only at
          // point-blank range, sniper/M16 from further than classic.
          gunExposed: ['pistol', 'shotgun', 'sniper', 'm16', 'silenced'].includes(pl.weapon),
          detectRadius:
            pl.weapon === 'silenced'
              ? GAME_CONSTANTS.SILENCED_PARROT_DETECT_RADIUS
              : pl.weapon === 'sniper' || pl.weapon === 'm16'
                ? GAME_CONSTANTS.CLASS_PARROT_DETECT_RADIUS
                : GAME_CONSTANTS.PARROT_DETECT_RADIUS,
        })),
      (x1, z1, x2, z2) => this.segmentBlockedBySmoke(x1, z1, x2, z2),
      this.pendingEvents
    );
    this.updateRounds(now);
    this.updateSupplyDrop(now);
    this.updateGolden(now);
    this.updateCoconutCooking(now);
    this.updateProjectiles(dt, now);
    this.updateKraken(now);
    this.updateVolcano(dt, now);
    this.updatePredatorSeagulls(now);
    if (!this.coconutPickup && now >= this.nextCoconutSpawnAt) {
      this.spawnCoconutPickup();
    }

    // Spawn new random ammo treasure boxes over time up to the cap (never overriding existing boxes!)
    if (now >= this.nextAmmoBoxSpawnAt) {
      if (this.ammoBoxes.length < GAME_CONSTANTS.AMMO_BOX_MAX_ACTIVE) {
        this.trySpawnAmmoBox();
      }
      this.nextAmmoBoxSpawnAt =
        now +
        GAME_CONSTANTS.AMMO_BOX_SPAWN_MIN_MS +
        Math.random() *
          (GAME_CONSTANTS.AMMO_BOX_SPAWN_MAX_MS - GAME_CONSTANTS.AMMO_BOX_SPAWN_MIN_MS);
    }
    if (!this.shotgunPickup && now >= this.nextShotgunSpawnAt) {
      this.spawnShotgunPickup();
    }

    for (const player of this.playersById.values()) {
      if (!player.joined) continue;

      if (player.chatText && now > player.chatUntil) {
        player.chatText = undefined;
      }

      // Cinematic hard cap: if the client never reported landing,
      // the drop ends here and protection expires on schedule.
      if (player.cinematicUntil > 0 && now >= player.cinematicUntil) {
        player.cinematicUntil = 0;
        player.y = getTerrainHeight(player.x, player.z);
        if (player.state === 'parachuting') player.state = 'idle';
      }

      if (!player.alive) {
        player.waterSince = null;
        if (now >= player.respawnAt) {
          this.spawnPlayer(player);
        }
        continue;
      }

      // Kraken easter egg: continuous time in water (wading counts,
      // leaving the water resets the timer). Each entry re-rolls the
      // 2-5s reaction threshold.
      if (getTerrainHeight(player.x, player.z) < GAME_CONSTANTS.KRAKEN_DEPTH && now >= player.burrowUntil && now >= player.spawnProtectionUntil) {
        if (player.waterSince === null) {
          player.waterSince = now;
          player.krakenThresholdMs = rollKrakenThresholdMs();
          player.lastKrakenBubbleAt = 0; // first bubbles immediately
        }
      } else {
        player.waterSince = null;
      }

      // Infer movement speed from path distance over a rolling 600ms
      // window so regen can tell sprinting from walking/stationary.
      // (Instantaneous per-tick speed is too jittery: client inputs and
      // server ticks are both 20Hz but not phase-locked.)
      player.speedSamples.push({
        t: now,
        d: Math.hypot(player.x - player.prevX, player.z - player.prevZ),
      });
      while (player.speedSamples.length > 0 && now - player.speedSamples[0].t > 600) {
        player.speedSamples.shift();
      }
      const pathDist = player.speedSamples.reduce((sum, sm) => sum + sm.d, 0);
      player.moveSpeed = pathDist / 0.6;
      player.prevX = player.x;
      player.prevZ = player.z;

      // Movement-aware regen: not running heals fast, sprinting much
      // slower, cover fastest. See regenProfile / constants.
      const cover = getCoverTypeAt(player.x, player.z);
      const { delayMs: regenDelay, hpPerSec: regenRate } = regenProfile(
        player.moveSpeed,
        cover !== 'none'
      );
      const smokeBuffed = this.isSmokeBuffed(player, now);
      if (smokeBuffed) {
        // Joke cost: -1 HP/s while buffed, floored at 1 HP so it never
        // kills. Regen is paused during the buff so the drain is real;
        // lastDamagedAt is untouched, so regen resumes normally after.
        player.hp = Math.max(
          GAME_CONSTANTS.SMOKE_HP_FLOOR,
          player.hp - GAME_CONSTANTS.SMOKE_HP_DRAIN_PER_SEC * dt
        );
      } else if (player.hp < player.maxHp && now - player.lastDamagedAt >= regenDelay) {
        player.hp = Math.min(player.maxHp, player.hp + regenRate * dt);
      }

      if (player.buryStartAt !== null) {
        const elapsed = now - player.buryStartAt;
        if (elapsed >= GAME_CONSTANTS.BURY_DURATION_MS) {
          player.buryStartAt = null;
          player.weapon = 'hidden';
          player.state = 'idle';
          this.pendingEvents.push({
            type: 'bury_complete',
            crabId: player.id,
            x: round2(player.x),
            y: round2(player.y),
            z: round2(player.z),
          });
        }
      }

      // Check pistol reload completion (hit [R] to load 5 fresh bullets from a clip!)
      if (player.reloadStartAt !== null) {
        if (now - player.reloadStartAt >= classReloadMs(player.crabClass)) {
          player.reloadStartAt = null;
          if (player.clips > 0) {
            player.clips -= 1;
            player.ammo = player.maxAmmo;
          }
        }
      }

      // Check 3-second small ammo treasure box looting completion (adds +2 spare clips!)
      if (player.lootStartAt !== null && player.lootBoxId !== null) {
        const boxIdx = this.ammoBoxes.findIndex((b) => b.id === player.lootBoxId);
        if (boxIdx === -1) {
          player.lootStartAt = null;
          player.lootBoxId = null;
          player.state = 'idle';
        } else if (now - player.lootStartAt >= GAME_CONSTANTS.AMMO_BOX_LOOT_MS) {
          const box = this.ammoBoxes[boxIdx];
          this.ammoBoxes.splice(boxIdx, 1);
          player.lootStartAt = null;
          player.lootBoxId = null;
          player.state = 'idle';
          player.clips += classAmmoBoxClips(player.crabClass);
          player.smokeBombs = Math.min(GAME_CONSTANTS.SMOKE_BOMB_MAX, player.smokeBombs + 1);
          this.pendingEvents.push({
            type: 'box_looted',
            crabId: player.id,
            x: round2(box.x),
            y: round2(box.y),
            z: round2(box.z),
          });
        }
      }

      // Supply unpack: 6s channel, claim once. Damage/release/move
      // already interrupted it (damagePlayer / supply_cancel / anchor).
      if (player.supplyStartAt !== null) {
        const drop = this.supplyDrop;
        if (!drop || drop.state !== 'landed') {
          player.supplyStartAt = null;
          if (player.state === 'loot_box') player.state = 'idle';
        } else if (now - player.supplyStartAt >= GAME_CONSTANTS.SUPPLY_UNPACK_MS) {
          player.supplyStartAt = null;
          player.state = 'idle';
          this.claimSupplyDrop(player, now);
        }
      }

      // Easter egg: 3-second smoke channel completion -> 45s buff. The pack
      // is consumed (respawns in 60s); if another crab finished the same
      // pack first, this channel fizzles. Re-smoking refreshes, never stacks.
      if (player.smokeStartAt !== null && player.smokePackId !== null) {
        const pack = this.cigarettePacks.find((pk) => pk.id === player.smokePackId);
        if (!pack || now < pack.availableAt) {
          this.cancelSmokeChannel(player);
        } else if (now - player.smokeStartAt >= GAME_CONSTANTS.SMOKE_CHANNEL_MS) {
          pack.availableAt = now + GAME_CONSTANTS.SMOKE_PACK_RESPAWN_MS;
          player.smokeStartAt = null;
          player.smokePackId = null;
          player.state = 'idle';
          player.smokeBuffUntil = now + GAME_CONSTANTS.SMOKE_BUFF_MS;
          this.pendingEvents.push({
            type: 'smoke_complete',
            crabId: player.id,
            x: round2(player.x),
            y: round2(player.y),
            z: round2(player.z),
          });
        }
      }

      // Pop player crab cleanly back out of the sand once burrow finishes!
      if (player.state === 'burrowed' && now >= player.burrowUntil) {
        player.state = 'idle';
      }

      if (player.emptyPistolHideAt > 0 && now >= player.emptyPistolHideAt) {
        player.emptyPistolHideAt = 0;
        if (
          (['pistol', 'sniper', 'm16', 'silenced'].includes(player.weapon) &&
            player.ammo === 0 && player.clips === 0) ||
          (player.weapon === 'shotgun' && player.shotgunAmmo === 0)
        ) {
          player.weapon = 'hidden';
        }
      }

      if (player.weapon === 'knife' && now >= player.knifeVisibleUntil) {
        player.weapon = 'hidden';
        if (player.state === 'knife_slash') {
          player.state = 'idle';
        }
      }
    }

    // Compact wire tuples (see shared/protocol.ts): ~3x smaller than keyed
    // objects, which matters at 25 NPC crabs x 20Hz x every client.
    const crabs: CrabWire[] = this.npcManager.getWireSnapshots();
    for (const player of this.playersById.values()) {
      if (!player.joined || !player.alive) continue;
      const buryProgress =
        player.buryStartAt !== null
          ? Math.min(1, (now - player.buryStartAt) / GAME_CONSTANTS.BURY_DURATION_MS)
          : 0;
      const wire: CrabWire = [
        player.id, round2(player.x), round2(player.y), round2(player.z),
        round2(player.rotY), round2(player.scale), Math.round(player.hp),
        crabStateIndex(player.state), weaponStateIndex(player.weapon),
        round2(buryProgress),
        (this.isSmokeBuffed(player, now) ? 1 : 0) |
          (player.id === this.kingId ? 2 : 0) |
          (player.shellIdx << 6) |
          (player.hatIdx << 9) |
          (player.isDevil ? 4096 : 0) |
          (player.coconutCookStartedAt !== null ? 8192 : 0) |
          (player.state === 'parachuting' ? 16384 : 0) |
          (player.konamiShades ? 65536 : 0) |
          (now < player.voiceSpeakingUntil ? 131072 : 0) |
          (crabClassIndex(player.crabClass) << 18) |
          // Assassin crouch camouflage (cover state = crouched).
          (player.crabClass === 'assassin' && player.state === 'cover' ? 1048576 : 0),
      ];
      wire.push(player.chatText);
      wire.push(Math.round(player.armor));
      crabs.push(wire);
    }

    const seagulls: SeagullWire[] = this.seagulls.map((g) => [
      g.id, round2(g.x), round2(g.y), round2(g.z), round2(g.rotY), round2(g.pitch),
      g.phase === 'escape' ? 1 : 0, g.targetId, round2(g.targetX), round2(g.targetZ),
    ]);

    const ammoBoxes: AmmoBoxWire[] = this.ammoBoxes.map((b) => [
      b.id, round2(b.x), round2(b.y), round2(b.z), round2(b.rotY),
    ]);

    const cigarettePacks: CigarettePackWire[] = this.cigarettePacks.map((pk) => [
      pk.id, round2(pk.x), round2(pk.y), round2(pk.z), round2(pk.rotY),
      now >= pk.availableAt ? 1 : 0,
    ]);

    const shotgunPickup: ShotgunPickupSnapshot | null = this.shotgunPickup
      ? {
          id: this.shotgunPickup.id,
          x: round2(this.shotgunPickup.x),
          y: round2(this.shotgunPickup.y),
          z: round2(this.shotgunPickup.z),
        }
      : null;

    // Leaderboard only re-sent when it actually changes (kills/joins/deaths).
    const leaderboardWire: LeaderboardWire[] = this.getLeaderboard().map((e) => [
      e.id, e.name, e.playerKills, e.npcKills, e.score, e.alive ? 1 : 0, e.respects,
      crabClassIndex(e.crabClass ?? 'assassin'),
    ]);
    const leaderboardJson = JSON.stringify(leaderboardWire);
    if (leaderboardJson !== this.lastLeaderboardJson) {
      this.lastLeaderboardJson = leaderboardJson;
      this.leaderboardVersion++;
    }
    const coconutPickup: ShotgunPickupSnapshot | null = this.coconutPickup
      ? {
          id: this.coconutPickup.id,
          x: round2(this.coconutPickup.x),
          y: round2(this.coconutPickup.y),
          z: round2(this.coconutPickup.z),
        }
      : null;
    const projectiles: ProjectileWire[] = this.projectiles.map((pr) => [
      pr.id, pr.kind === 'coconut' ? 1 : 0, round2(pr.x), round2(pr.y), round2(pr.z),
    ]);
    const parrots: ParrotWire[] = this.parrotManager.getWireSnapshots(now);
    const volcanoWire: VolcanoWire = [
      this.volcanoPhase === 'erupting' ? 2 : this.volcanoPhase === 'warning' ? 1 : 0,
      this.volcanoPhase === 'warning'
        ? round2(Math.max(0, Math.min(1, 1 - (this.volcanoPhaseEndsAt - now) / GAME_CONSTANTS.VOLCANO_WARNING_MS)))
        : this.volcanoPhase === 'erupting'
          ? round2(Math.max(0, Math.min(1, (this.volcanoPhaseEndsAt - now) / 6000)))
          : 0,
      this.volcanoRocks
        .filter((r) => now >= r.launchedAt)
        .map((r) => [
          r.id, round2(r.x), round2(r.y), round2(r.z),
          round2(r.targetX), round2(r.targetZ),
          Math.max(0, Math.round(r.impactAt - now)),
          round2(Math.max(0, Math.min(1, (now - r.launchedAt) / Math.max(1, r.impactAt - r.launchedAt)))),
        ] as VolcanoWire[2][number]),
    ];
    const animals: AnimalWire[] = this.wildlifeManager.getWire();
    const smokeClouds: SmokeCloudWire[] = this.smokeClouds.map((cl) => [
      cl.id, round2(cl.x), round2(cl.y), round2(cl.z), cl.radius,
      round2(Math.max(0, (cl.until - now) / GAME_CONSTANTS.SMOKE_CLOUD_MS)),
    ]);
    const roundJson = JSON.stringify({
      phase: this.roundPhase,
      roundNumber: this.roundNumber,
      endsInMs: Math.max(0, this.roundEndsAt - now),
      kingId: this.kingId,
      mutator: this.mutator,
    });
    const rosterWire: RosterWire[] = Array.from(this.playersById.values())
      .filter((pl) => pl.joined)
      .map((pl) => [pl.id, pl.name] as RosterWire);
    const rosterJson = JSON.stringify(rosterWire);
    if (rosterJson !== this.lastRosterJson) {
      this.lastRosterJson = rosterJson;
      this.rosterVersion++;
    }
    const onlinePlayers = this.getJoinedPlayerCount();
    const eventsToSend = this.pendingEvents.length > 0 ? this.pendingEvents.splice(0) : null;
    // Serialize the shared parts ONCE per tick; previously the whole ~21KB
    // snapshot was JSON.stringify'd separately for every client. Only the
    // small per-player `self` object differs, so it is spliced in below.
    const eventsJson = eventsToSend
      ? JSON.stringify({ type: 'events', events: eventsToSend })
      : null;
    const snapshotHead =
      `{"type":"snapshot","serverTime":${now},"crabs":${JSON.stringify(crabs)}` +
      `,"animals":${JSON.stringify(animals)}` +
      `,"seagulls":${JSON.stringify(seagulls)},"ammoBoxes":${JSON.stringify(ammoBoxes)}` +
      `,"cigarettePacks":${JSON.stringify(cigarettePacks)}` +
      `,"shotgunPickup":${JSON.stringify(shotgunPickup)},"coconutPickup":${JSON.stringify(coconutPickup)}` +
      `,"projectiles":${JSON.stringify(projectiles)},"smokeClouds":${JSON.stringify(smokeClouds)}` +
      `,"parrots":${JSON.stringify(parrots)},"volcano":${JSON.stringify(volcanoWire)}` +
      `,"meme":[${Math.max(0, this.raveUntil - now)},${this.toiletClaimed ? 0 : 1}]` +
      `,"supplyDrop":${JSON.stringify(this.supplyDropSnapshot(now))}` +
      `,"round":${roundJson},"onlinePlayers":${onlinePlayers},"self":`;
    const snapshotTailWithLeaderboard = `,"leaderboard":${leaderboardJson}}`;
    const snapshotTailWithRoster = `,"roster":${rosterJson}}`;
    const snapshotTailWithBoth = `,"leaderboard":${leaderboardJson},"roster":${rosterJson}}`;
    const snapshotTail = '}';

    for (const player of this.clients.values()) {
      if (player.ws.readyState !== 1) continue;

      if (eventsJson) {
        this.sendRaw(player.ws, eventsJson);
      }

      const selfState: SelfPlayerState | undefined = player.joined
        ? {
            id: player.id,
            name: player.name,
            alive: player.alive,
            hp: Math.round(player.hp),
            maxHp: player.maxHp,
            respawnInMs: player.alive ? 0 : Math.max(0, player.respawnAt - now),
            ammo: player.ammo,
            maxAmmo: player.maxAmmo,
            clips: player.clips,
            reloadProgress:
              player.reloadStartAt !== null
                ? Math.min(1, (now - player.reloadStartAt) / classReloadMs(player.crabClass))
                : 0,
            shotgunAmmo: player.shotgunAmmo,
            weapon: player.weapon,
            crabClass: player.crabClass,
            armor: Math.round(player.armor),
            maxArmor: GAME_CONSTANTS.ARMOR_MAX,
            supplyProgress:
              player.supplyStartAt !== null
                ? Math.min(1, (now - player.supplyStartAt) / GAME_CONSTANTS.SUPPLY_UNPACK_MS)
                : 0,
            reloadMs: classReloadMs(player.crabClass),
            buryProgress:
              player.buryStartAt !== null
                ? Math.min(1, (now - player.buryStartAt) / GAME_CONSTANTS.BURY_DURATION_MS)
                : 0,
            lootProgress:
              player.lootStartAt !== null
                ? Math.min(1, (now - player.lootStartAt) / GAME_CONSTANTS.AMMO_BOX_LOOT_MS)
                : 0,
            smokeProgress:
              player.smokeStartAt !== null
                ? Math.min(1, (now - player.smokeStartAt) / GAME_CONSTANTS.SMOKE_CHANNEL_MS)
                : 0,
            smokeBuffRemainingMs: Math.max(0, player.smokeBuffUntil - now),
            burrowRemainingMs: Math.max(0, player.burrowUntil - now),
            burrowCooldownMs: Math.max(0, player.burrowCooldownUntil - now),
            rollCooldownMs: 0,
            inCover: getCoverTypeAt(player.x, player.z),
            score: player.score,
            playerKills: player.playerKills,
            npcKills: player.npcKills,
            smokeBombs: player.smokeBombs,
            coconuts: player.coconuts,
            streak: now < player.streakExpiresAt || player.streakPausedRemainingMs > 0 ? player.streak : 0,
            isKing: player.id === this.kingId,
            isDevil: player.isDevil,
            coconutCookMs:
              player.coconutCookStartedAt !== null
                ? Math.max(0, GAME_CONSTANTS.COCONUT_COOK_MS - (now - player.coconutCookStartedAt))
                : 0,
            spawnProtectionMs: Math.max(0, player.spawnProtectionUntil - now),
            respects: player.respects,
          }
        : undefined;

      const includeLeaderboard =
        player.sentLeaderboardVersion !== this.leaderboardVersion;
      if (includeLeaderboard) {
        player.sentLeaderboardVersion = this.leaderboardVersion;
      }
      const includeRoster = player.sentRosterVersion !== this.rosterVersion;
      if (includeRoster) player.sentRosterVersion = this.rosterVersion;
      this.sendRaw(
        player.ws,
        snapshotHead +
          JSON.stringify(selfState ?? null) +
          (includeLeaderboard && includeRoster
            ? snapshotTailWithBoth
            : includeLeaderboard
              ? snapshotTailWithLeaderboard
              : includeRoster
                ? snapshotTailWithRoster
                : snapshotTail)
      );
    }
  }

  /**
   * Relay one WebRTC signaling message. The sender id is stamped from
   * the socket's own player entity (any client-supplied `from` is
   * ignored, so spoofing is impossible), the recipient must be a
   * joined player other than the sender, payloads are size-capped and
   * re-built from validated fields, and rates are window-limited.
   * Audio never passes through here: this is offer/answer/ICE only.
   */
  private handleVoiceSignal(
    player: PlayerEntity,
    msg: Extract<ClientMessage, { type: 'voice_signal' }>,
    now: number
  ): void {
    if (!player.joined) return;
    if (typeof msg.to !== 'string' || msg.to.length === 0 || msg.to.length > 64) return;
    if (msg.to === player.id) return;
    const recipient = this.playersById.get(msg.to);
    if (!recipient || !recipient.joined || recipient.ws.readyState !== 1) return;
    if (!rateLimit(player.voiceSignalTimes, now, 240, 60000)) return;

    if (msg.kind === 'offer' || msg.kind === 'answer') {
      if (!rateLimit(player.voiceSdpTimes, now, 40, 60000)) return;
      if (typeof msg.sdp !== 'string' || msg.sdp.length < 10 || msg.sdp.length > 16384) return;
      if (!msg.sdp.startsWith('v=0')) return;
      this.send(recipient.ws, {
        type: 'voice_signal',
        from: player.id,
        kind: msg.kind,
        sdp: msg.sdp,
      });
      return;
    }
    if (msg.kind === 'ice') {
      const candidate = sanitizeIceCandidate(msg.candidate);
      if (candidate === undefined) return; // malformed; null = end-of-candidates, relayed
      this.send(recipient.ws, {
        type: 'voice_signal',
        from: player.id,
        kind: 'ice',
        candidate,
      });
    }
  }

  private getJoinedPlayerCount(): number {
    let n = 0;
    for (const p of this.playersById.values()) if (p.joined) n++;
    return n;
  }

  private getLeaderboard(): LeaderboardEntry[] {
    const entries: LeaderboardEntry[] = [];
    for (const p of this.playersById.values()) {
      if (!p.joined) continue;
      entries.push({
        id: p.id,
        name: p.name,
        playerKills: p.playerKills,
        npcKills: p.npcKills,
        score: p.score,
        alive: p.alive,
        respects: p.respects,
      });
    }
    entries.sort(
      (a, b) => b.score - a.score || b.playerKills - a.playerKills || b.npcKills - a.npcKills
    );
    return entries.slice(0, 10);
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    this.sendRaw(ws, JSON.stringify(msg));
  }

  private sendRaw(ws: WebSocket, json: string): void {
    try {
      ws.send(json);
    } catch {
      // Ignore broken socket
    }
  }
}

/** Sliding-window rate limit: true (and records) if under the cap. */
function rateLimit(times: number[], now: number, max: number, windowMs: number): boolean {
  while (times.length > 0 && now - times[0] >= windowMs) times.shift();
  if (times.length >= max) return false;
  times.push(now);
  return true;
}

/**
 * Validate + rebuild an ICE candidate from known fields only.
 * Returns the sanitized candidate, null for end-of-candidates, or
 * undefined for malformed input (dropped).
 */
function sanitizeIceCandidate(raw: unknown): VoiceIceCandidate | null | undefined {
  if (raw === null) return null;
  if (typeof raw !== 'object' || raw === undefined) return undefined;
  const c = raw as Record<string, unknown>;
  if (typeof c.candidate !== 'string' || c.candidate.length > 1024) return undefined;
  if (c.sdpMid !== null && c.sdpMid !== undefined &&
      (typeof c.sdpMid !== 'string' || c.sdpMid.length > 64)) return undefined;
  if (c.sdpMLineIndex !== null && c.sdpMLineIndex !== undefined &&
      (!Number.isInteger(c.sdpMLineIndex) ||
        (c.sdpMLineIndex as number) < 0 || (c.sdpMLineIndex as number) > 16)) return undefined;
  if (c.usernameFragment !== null && c.usernameFragment !== undefined &&
      (typeof c.usernameFragment !== 'string' || c.usernameFragment.length > 256)) return undefined;
  return {
    candidate: c.candidate,
    sdpMid: (c.sdpMid as string | null | undefined) ?? null,
    sdpMLineIndex: (c.sdpMLineIndex as number | null | undefined) ?? null,
    usernameFragment: (c.usernameFragment as string | null | undefined) ?? null,
  };
}

/**
 * ICE servers handed to clients in `welcome`: public STUN always,
 * plus TURN when configured via env (TURN_URL, comma-separated for
 * multiple URLs, TURN_USERNAME, TURN_CREDENTIAL). No secrets in the
 * repo. Note TURN credentials are necessarily visible to joined
 * clients, so prefer ephemeral/time-limited credentials from a
 * coturn REST setup or a provider like Twilio over a static password.
 */
function voiceIceServers(): VoiceIceServer[] {
  const servers: VoiceIceServer[] = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  const turnUrl = process.env.TURN_URL || process.env.TURN_URLS;
  if (turnUrl) {
    const urls = turnUrl.split(',').map((u) => u.trim()).filter(Boolean);
    if (urls.length > 0) {
      servers.push({
        urls,
        username: process.env.TURN_USERNAME || undefined,
        credential: process.env.TURN_CREDENTIAL || undefined,
      });
    }
  }
  return servers;
}

function intersectRaySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  r: number
): number | null {
  const ocx = ox - cx;
  const ocy = oy - cy;
  const ocz = oz - cz;
  const b = ocx * dx + ocy * dy + ocz * dz;
  const c = ocx * ocx + ocy * ocy + ocz * ocz - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

function intersectRayCircleXZ(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  r: number
): number | null {
  const a = dx * dx + dz * dz;
  if (a < 1e-6) return null;
  const ocx = ox - cx;
  const ocz = oz - cz;
  const b = ocx * dx + ocz * dz;
  const c = ocx * ocx + ocz * ocz - r * r;
  const disc = b * b - a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 ? t : null;
}
