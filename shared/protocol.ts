import { CRAB_CLASSES } from './constants.js';
import type { CrabClassId } from './constants.js';

export type CrabActionState =
  | 'idle'
  | 'walk'
  | 'panic'
  | 'jump'
  | 'roll'
  | 'cover'
  | 'dig'
  | 'talk'
  | 'wade'
  | 'bury_gun'
  | 'loot_box'
  | 'smoking'
  | 'burrowed'
  | 'knife_slash'
  | 'parachuting'
  | 'dance'
  | 'salute'
  | 'sit'
  | 'dead';

export type WeaponVisualState =
  | 'hidden' | 'pistol' | 'shotgun' | 'knife'
  | 'sniper' | 'm16' | 'silenced';

/** Server-side projectile hit zone on a crab (knife/seagull have no zones). */
export type HitZone = 'head' | 'body' | 'limb';

// ---------------------------------------------------------------------------
// Compact snapshot wire encoding (perf).
//
// A full snapshot is 25 NPCs + players at 20Hz. As keyed JSON objects that
// was ~21KB per snapshot (~414KB/s per client), 96% of it crab objects whose
// keys alone were ~half the bytes. On the wire each crab is therefore a
// positional tuple with enum states as small ints; client/network.ts decodes
// tuples back into the readable CrabSnapshot objects the engine uses, so game
// code never sees the compact form. Server and client ship together, so the
// tuple layout only needs to stay in sync within this file.
//
// CrabWire: [id, x, y, z, rotY, scale, hp, stateIdx, weaponIdx, buryProgress, flags, chatText?]
// flags: bit0 cigarette-buffed, bit1 King Crab, bit2 golden crab,
// bits3-5 reserved (was wanted stars, removed), bits6-8 shell, bits9-11 hat,
// bit12 THE DEVIL (karma transformation), bit13 cooking a coconut bomb
// (held in claw, fuse lit; visible tell for everyone), bit14 parachuting
// (cinematic join drop; spawn-protected, canopy visible to everyone),
// bit15 Monday coffee crab (cup + tie + eye bags), bit16 Konami pixel
// sunglasses (DEAL WITH IT, until death), bit17 push-to-talk voice
// speaking (proximity voice chat; audio itself is peer-to-peer).
// maxHp is omitted: it is CRAB_MAX_HP (100) for every crab, NPC and player.
// ---------------------------------------------------------------------------
export const CRAB_STATE_ORDER: CrabActionState[] = [
  'idle', 'walk', 'panic', 'jump', 'roll', 'cover', 'dig', 'talk', 'wade',
  'bury_gun', 'loot_box', 'smoking', 'burrowed', 'knife_slash', 'parachuting', 'dance', 'salute', 'sit', 'dead',
];
export const WEAPON_STATE_ORDER: WeaponVisualState[] = [
  'hidden', 'pistol', 'shotgun', 'knife', 'sniper', 'm16', 'silenced',
];

export type CrabWire = [
  string, number, number, number, number, number, number, number, number, number, number,
  (string | undefined)?,
  (number | undefined)?, // armor pool (players)
];
// [id, x, y, z, rotY, available(0|1)] — shipwreck cigarette packs (easter egg)
export type CigarettePackWire = [string, number, number, number, number, number];
// [id, x, y, z, rotY, pitch, phaseIdx(0=dive,1=escape), targetId, targetX, targetZ]
export type SeagullWire = [string, number, number, number, number, number, number, string, number, number];
// [id, x, y, z, rotY]
export type AmmoBoxWire = [string, number, number, number, number];
// [id, name, playerKills, npcKills, score, alive(0|1), respects]
export type LeaderboardWire = [string, string, number, number, number, number, number?, number?];
// Meme-egg snapshot state: [raveEndsInMs, goldenToiletAvailable(0|1)]
export type MemeWire = [number, number];
// [id, kindIdx(0=smoke bomb,1=coconut), x, y, z] — airborne/landed throwables
export type ProjectileWire = [string, number, number, number, number];
// [id, x, y, z, radius, remainingRatio] — active smoke clouds
export type SmokeCloudWire = [string, number, number, number, number, number];
// [id, name] — player roster, sent only when it changes (nameplates)
export type RosterWire = [string, string];
// [id, x, y, z, rotY, stateIdx(0=perched,1=flying,2=mobbing), targetId, squawking(0|1), colorIdx]
export type ParrotWire = [string, number, number, number, number, number, string, number, number];

// Volcano event wire: [phaseIdx(0=idle,1=warning,2=erupting), phaseRatio, rocks]
// rock: [id, x, y, z, targetX, targetZ, impactInMs, flightRatio]
export type VolcanoRockWire = [string, number, number, number, number, number, number, number];
export type VolcanoWire = [number, number, VolcanoRockWire[]];

// ---- Island wildlife (ambient turtles, snakes, iguanas; killing them costs karma) ----
export type AnimalKind = 'turtle' | 'snake' | 'iguana';
export type AnimalState = 'idle' | 'walk' | 'hide' | 'flee';
export const ANIMAL_KIND_ORDER: AnimalKind[] = ['turtle', 'snake', 'iguana'];
export const ANIMAL_STATE_ORDER: AnimalState[] = ['idle', 'walk', 'hide', 'flee'];
export const ANIMAL_NAMES: Record<AnimalKind, string> = {
  turtle: 'sea turtle',
  snake: 'sand snake',
  iguana: 'iguana',
};
// [id, kindIdx, x, y, z, rotY, stateIdx, hp, maxHp]
export type AnimalWire = [string, number, number, number, number, number, number, number, number];

export interface AnimalSnapshot {
  id: string;
  kind: AnimalKind;
  x: number;
  y: number;
  z: number;
  rotY: number;
  state: AnimalState;
  hp: number;
  maxHp: number;
}

export interface RoundState {
  phase: 'playing' | 'intermission';
  roundNumber: number;
  endsInMs: number;
  kingId: string | null;
  mutator: string; // MutatorId from shared/constants
}

export function crabStateIndex(state: CrabActionState): number {
  return CRAB_STATE_ORDER.indexOf(state);
}
export function weaponStateIndex(weapon: WeaponVisualState): number {
  return WEAPON_STATE_ORDER.indexOf(weapon);
}

/** Decodes a raw parsed snapshot message (tuples) into engine-ready objects. */
export function decodeSnapshotMessage(raw: any): ServerMessage {
  const crabs: CrabSnapshot[] = (raw.crabs as CrabWire[]).map((c) => ({
    id: c[0], x: c[1], y: c[2], z: c[3], rotY: c[4], scale: c[5], hp: c[6],
    maxHp: 100,
    state: CRAB_STATE_ORDER[c[7]] ?? 'idle',
    weapon: WEAPON_STATE_ORDER[c[8]] ?? 'hidden',
    buryProgress: c[9],
    smokeBuffed: ((c[10] ?? 0) & 1) === 1,
    isKing: ((c[10] ?? 0) & 2) === 2,
    isGolden: ((c[10] ?? 0) & 4) === 4,
    shellIdx: ((c[10] ?? 0) >> 6) & 7,
    hatIdx: ((c[10] ?? 0) >> 9) & 7,
    isDevil: ((c[10] ?? 0) & 4096) === 4096,
    coconutCooking: ((c[10] ?? 0) & 8192) === 8192,
    parachuting: ((c[10] ?? 0) & 16384) === 16384,
    isCoffee: ((c[10] ?? 0) & 32768) === 32768,
    konamiShades: ((c[10] ?? 0) & 65536) === 65536,
    voiceSpeaking: ((c[10] ?? 0) & 131072) === 131072,
    crabClass: CRAB_CLASSES[((c[10] ?? 0) >> 18) & 3]?.id ?? 'assassin',
    camo: ((c[10] ?? 0) & 1048576) === 1048576,
    armor: c[12] ?? 0,
    chatText: c[11],
  }));
  const seagulls: PredatorSeagullSnapshot[] = ((raw.seagulls ?? []) as SeagullWire[]).map((g) => ({
    id: g[0], x: g[1], y: g[2], z: g[3], rotY: g[4], pitch: g[5],
    phase: g[6] === 1 ? 'escape' : 'dive',
    targetId: g[7], targetX: g[8], targetZ: g[9],
  }));
  const ammoBoxes: AmmoBoxSnapshot[] = ((raw.ammoBoxes ?? []) as AmmoBoxWire[]).map((b) => ({
    id: b[0], x: b[1], y: b[2], z: b[3], rotY: b[4],
  }));
  // Leaderboard is only sent when it changes (or first snapshot for a client);
  // undefined means "keep the previous one".
  const cigarettePacks: CigarettePackSnapshot[] = ((raw.cigarettePacks ?? []) as CigarettePackWire[]).map(
    (pk) => ({ id: pk[0], x: pk[1], y: pk[2], z: pk[3], rotY: pk[4], available: pk[5] === 1 })
  );
  const leaderboard: LeaderboardEntry[] | undefined = raw.leaderboard
    ? (raw.leaderboard as LeaderboardWire[]).map((e) => ({
        id: e[0], name: e[1], playerKills: e[2], npcKills: e[3], score: e[4], alive: e[5] === 1,
        respects: e[6] ?? 0,
        crabClass: CRAB_CLASSES[e[7] ?? 2]?.id ?? 'assassin',
      }))
    : undefined;
  const projectiles: ProjectileSnapshot[] = ((raw.projectiles ?? []) as ProjectileWire[]).map(
    (pr) => ({ id: pr[0], kind: pr[1] === 1 ? 'coconut' : 'smoke', x: pr[2], y: pr[3], z: pr[4] })
  );
  const smokeClouds: SmokeCloudSnapshot[] = ((raw.smokeClouds ?? []) as SmokeCloudWire[]).map(
    (cl) => ({ id: cl[0], x: cl[1], y: cl[2], z: cl[3], radius: cl[4], remainingRatio: cl[5] })
  );
  const parrots: ParrotSnapshot[] = ((raw.parrots ?? []) as ParrotWire[]).map((pr) => ({
    id: pr[0], x: pr[1], y: pr[2], z: pr[3], rotY: pr[4],
    state: pr[5] === 2 ? 'mobbing' : pr[5] === 1 ? 'flying' : 'perched',
    targetId: pr[6], squawking: pr[7] === 1, colorIdx: pr[8] ?? 0,
  }));
  const animals: AnimalSnapshot[] = ((raw.animals ?? []) as AnimalWire[]).map((a) => ({
    id: a[0],
    kind: ANIMAL_KIND_ORDER[a[1]] ?? 'turtle',
    x: a[2], y: a[3], z: a[4], rotY: a[5],
    state: ANIMAL_STATE_ORDER[a[6]] ?? 'idle',
    hp: a[7], maxHp: a[8],
  }));
  const volcanoRaw = (raw.volcano ?? [0, 0, []]) as VolcanoWire;
  const volcano: VolcanoSnapshot = {
    phase: volcanoRaw[0] === 2 ? 'erupting' : volcanoRaw[0] === 1 ? 'warning' : 'idle',
    phaseRatio: volcanoRaw[1] ?? 0,
    rocks: (volcanoRaw[2] ?? []).map((r) => ({
      id: r[0], x: r[1], y: r[2], z: r[3],
      targetX: r[4], targetZ: r[5], impactInMs: r[6], flightRatio: r[7],
    })),
  };
  const roster: RosterEntry[] | undefined = raw.roster
    ? (raw.roster as RosterWire[]).map((r) => ({ id: r[0], name: r[1] }))
    : undefined;
  return {
    type: 'snapshot',
    serverTime: raw.serverTime,
    crabs,
    animals,
    seagulls,
    ammoBoxes,
    cigarettePacks,
    shotgunPickup: raw.shotgunPickup ?? null,
    coconutPickup: raw.coconutPickup ?? null,
    projectiles,
    smokeClouds,
    parrots,
    volcano,
    supplyDrop: raw.supplyDrop ?? null,
    meme: {
      raveEndsInMs: (raw.meme as MemeWire | undefined)?.[0] ?? 0,
      toiletAvailable: ((raw.meme as MemeWire | undefined)?.[1] ?? 1) === 1,
    },
    round: raw.round,
    roster: roster as RosterEntry[],
    self: raw.self,
    leaderboard: leaderboard as LeaderboardEntry[],
    onlinePlayers: raw.onlinePlayers,
  };
}

/**
 * Compact state broadcast for ANY crab (NPC or player).
 */
export interface CrabSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  hp: number;
  maxHp: number;
  state: CrabActionState;
  weapon: WeaponVisualState;
  /** Bits 18-19 of wire flags. */
  crabClass: CrabClassId;
  /** Bit 20: assassin crouch camouflage active. */
  camo: boolean;
  /** Armor pool 0..50 (wire element 12, players only). */
  armor: number;
  buryProgress: number;
  /** Easter-egg cigarette buff active: cigarette visible in the claw. */
  smokeBuffed: boolean;
  isKing: boolean;
  isGolden: boolean;
  shellIdx: number;
  hatIdx: number;
  /** Karma transformation: killed 2 animals (parrots/seagulls), now THE DEVIL. */
  isDevil: boolean;
  /** Holding [H]: coconut bomb lit and cooking in the claw. */
  coconutCooking: boolean;
  /** Cinematic join drop: canopy out, spawn-protected until landing. */
  parachuting: boolean;
  /** Monday coffee crab NPC (meme egg): cup, tie, eye bags. */
  isCoffee: boolean;
  /** Konami code pixel sunglasses, worn until death. */
  konamiShades: boolean;
  /** Holding push-to-talk right now (proximity voice indicator). */
  voiceSpeaking: boolean;
  chatText?: string;
}

export interface PredatorSeagullSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  pitch: number;
  phase: 'dive' | 'escape';
  targetId: string;
  targetX: number;
  targetZ: number;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  playerKills: number;
  npcKills: number;
  score: number;
  alive: boolean;
  /** [F] respects paid this round (podium bragging rights). */
  respects: number;
  crabClass?: CrabClassId;
}

export interface MemeSnapshot {
  /** Ms left of the Crab Rave dance party; 0 = no rave. */
  raveEndsInMs: number;
  /** Golden toilet unclaimed this round (lid up, gold shining). */
  toiletAvailable: boolean;
}

export interface AmmoBoxSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface CigarettePackSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  available: boolean;
}

export interface ProjectileSnapshot {
  id: string;
  kind: 'smoke' | 'coconut';
  x: number;
  y: number;
  z: number;
}

export interface SmokeCloudSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  remainingRatio: number;
}

export interface ParrotSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  state: 'perched' | 'flying' | 'mobbing';
  targetId: string;
  squawking: boolean;
  colorIdx: number;
}

export interface VolcanoRockSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  targetX: number;
  targetZ: number;
  impactInMs: number;
  /** 0 at launch, 1 at impact; drives the shrinking marker ring. */
  flightRatio: number;
}

export interface VolcanoSnapshot {
  phase: 'idle' | 'warning' | 'erupting';
  /** Warning: 0..1 toward eruption. Erupting: 1 decaying to 0. Idle: 0. */
  phaseRatio: number;
  rocks: VolcanoRockSnapshot[];
}

export interface RosterEntry {
  id: string;
  name: string;
}

export interface ShotgunPickupSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface SupplyDropSnapshot {
  x: number; y: number; z: number;
  state: 'falling' | 'landed' | 'claimed';
  /** 0..1 fall progress (1 once landed). */
  fallProgress: number;
  /** Name of the player unpacking / who claimed it, if any. */
  claimerName?: string;
}

export interface SelfPlayerState {
  id: string;
  name: string;
  alive: boolean;
  hp: number;
  maxHp: number;
  respawnInMs: number;
  ammo: number;
  maxAmmo: number;
  clips: number;
  reloadProgress: number;
  shotgunAmmo: number;
  weapon: WeaponVisualState;
  crabClass: CrabClassId;
  armor: number;
  maxArmor: number;
  /** 0..1 supply-crate unpack channel progress. */
  supplyProgress: number;
  /** Class reload duration (ms) so the HUD timer is exact. */
  reloadMs: number;
  buryProgress: number;
  lootProgress: number;
  smokeProgress: number;
  smokeBuffRemainingMs: number;
  burrowRemainingMs: number;
  burrowCooldownMs: number;
  rollCooldownMs: number;
  inCover: 'none' | 'plant' | 'rock';
  score: number;
  playerKills: number;
  npcKills: number;
  smokeBombs: number;
  coconuts: number;
  streak: number;
  isKing: boolean;
  // Karma is deliberately NOT sent: the count is hidden. Innocent kills
  // only flash a "-1 karma" popup (KarmaEvent) on the killer's screen.
  isDevil: boolean;
  /** Ms left before the held coconut explodes in hand; 0 = not cooking. */
  coconutCookMs: number;
  /** Cinematic-join spawn protection left; >0 = cannot be damaged. */
  spawnProtectionMs: number;
  /** [F] respects paid this round. */
  respects: number;
}

export interface ShotEvent {
  type: 'shot';
  shooterId: string;
  weapon: 'pistol' | 'shotgun' | 'sniper' | 'm16' | 'silenced';
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  pellets?: Array<{ toX: number; toY: number; toZ: number }>;
  hit: boolean;
}

export interface SlashEvent {
  type: 'slash';
  attackerId: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface HitEvent {
  type: 'hit';
  victimId: string;
  victimIsPlayer: boolean;
  attackerId: string;
  weapon: 'pistol' | 'shotgun' | 'knife' | 'seagull' | 'coconut' | 'kraken' | 'volcano' | 'sniper' | 'm16' | 'silenced';
  damage: number;
  hpRemaining: number;
  x: number;
  y: number;
  z: number;
  /** Projectile zone that was struck (absent for knife/seagull). */
  zone?: HitZone;
  /** True when a head-zone hit landed (pistol headshot / shotgun head pellet). */
  headshot?: boolean;
  /** Portion absorbed by armor pool (blue sparks). */
  armorDamage?: number;
  armorRemaining?: number;
  /** Victim was an animal (parrot/seagull/wildlife): -1 karma on kill. */
  animal?: 'parrot' | 'seagull' | AnimalKind;
  /** Attack direction (attacker -> victim) for directional blood spray. */
  dirX?: number;
  dirY?: number;
  dirZ?: number;
}

export interface KillEvent {
  type: 'kill';
  victimId: string;
  victimIsPlayer: boolean;
  victimName?: string;
  victimScale: number;
  killerId: string;
  killerName: string;
  weapon: 'pistol' | 'shotgun' | 'knife' | 'seagull' | 'coconut' | 'kraken' | 'volcano' | 'sniper' | 'm16' | 'silenced';
  /** Points awarded for this kill (incl. streak bonus / mutator). */
  points?: number;
  /** Killer's current killstreak after this kill. */
  streak?: number;
  /** Victim was the golden crab. */
  golden?: boolean;
  /** Victim was THE DEVIL: points include the devil bounty. */
  devilBounty?: boolean;
  /** Killing blow struck the head zone. */
  headshot?: boolean;
  /** Portion absorbed by armor pool (blue sparks). */
  armorDamage?: number;
  armorRemaining?: number;
  /** Victim was an animal (parrot/seagull/wildlife): 0 points, -1 karma. */
  animal?: 'parrot' | 'seagull' | AnimalKind;
  /** Victim was the Monday coffee crab: 0 points, -2 karma. He just wanted coffee. */
  coffee?: boolean;
  /** Parrot color variant, for the feather burst. */
  animalColorIdx?: number;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirY: number;
  dirZ: number;
}

export interface BuryCompleteEvent {
  type: 'bury_complete';
  crabId: string;
  x: number;
  y: number;
  z: number;
}

export interface BoxLootedEvent {
  type: 'box_looted';
  crabId: string;
  x: number;
  y: number;
  z: number;
}

export interface SupplyDropEvent {
  type: 'supply_drop';
  x: number;
  z: number;
}

export interface SupplyClaimedEvent {
  type: 'supply_claimed';
  crabId: string;
  name: string;
  x: number;
  y: number;
  z: number;
}

export interface SmokeCompleteEvent {
  type: 'smoke_complete';
  crabId: string;
  x: number;
  y: number;
  z: number;
}

export interface ShotgunPickedEvent {
  type: 'shotgun_picked';
  crabId: string;
  x: number;
  y: number;
  z: number;
}

export interface SeagullSwoopEvent {
  type: 'seagull_swoop';
  x: number;
  y: number;
  z: number;
  targetId: string;
  isStrike: boolean;
  dodged?: boolean;
}

export interface DodgeEvent {
  type: 'dodge';
  crabId: string;
  x: number;
  y: number;
  z: number;
}

export interface ThrowEvent {
  type: 'throw';
  crabId: string;
  kind: 'smoke' | 'coconut';
  x: number;
  y: number;
  z: number;
}

export interface SmokeCloudEvent {
  type: 'smoke_cloud';
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface ExplosionEvent {
  type: 'explosion';
  x: number;
  y: number;
  z: number;
  radius: number;
  /** Concussion zone: survivors inside get dizziness/camera sway. The
   * client derives intensity from its distance via concussionIntensity(). */
  concussionRadius: number;
  concussionMs: number;
  /** Knockback for the receiving client if it is in range (dir + power). */
  knockDirX: number;
  knockDirZ: number;
  knockPower: number;
  /** True when a cooked coconut went off in the holder's claw. */
  inHand?: boolean;
}

export interface CoconutPickedEvent {
  type: 'coconut_picked';
  crabId: string;
  x: number;
  y: number;
  z: number;
}

export interface StreakEvent {
  type: 'streak';
  crabId: string;
  killerName: string;
  streak: number;
  headshot: boolean;
}

export interface RoundEndEvent {
  type: 'round_end';
  roundNumber: number;
  winnerId: string | null;
  winnerName: string | null;
  standings: LeaderboardEntry[];
}

export interface RoundStartEvent {
  type: 'round_start';
  roundNumber: number;
  mutator: string;
  kingId: string | null;
  kingName: string | null;
}

export interface FinalMinuteEvent {
  type: 'final_minute';
  roundNumber: number;
}

export interface GoldenSpawnEvent {
  type: 'golden_spawn';
  x: number;
  y: number;
  z: number;
}

export interface TauntEvent {
  type: 'taunt';
  crabId: string;
  tauntIdx: number;
  x: number;
  y: number;
  z: number;
}

/** Bubbling tell around a player whose kraken timer is running. */
export interface KrakenBubblesEvent {
  type: 'kraken_bubbles';
  targetId: string;
  x: number;
  z: number;
  /** 0..1, elapsed / rolled threshold; bubbles intensify as it nears 1. */
  intensity: number;
}

export interface KrakenWarnEvent {
  type: 'kraken_warn';
  targetId: string;
  x: number;
  z: number;
}

export interface KrakenStrikeEvent {
  type: 'kraken_strike';
  targetId: string;
  x: number;
  z: number;
  /** True if the slap connected (victim still in the water). */
  hit: boolean;
  knockDirX: number;
  knockDirZ: number;
  knockPower: number;
}

/**
 * An animal kill (parrot/seagull) stained the killer's soul. Broadcast like other
 * events, but only the killer's client shows it: a "-1 karma" popup.
 * The karma total itself is never displayed or sent.
 */
export interface KarmaEvent {
  type: 'karma';
  crabId: string;
  /** -1 per animal; -2 for the Monday coffee crab. */
  delta: number;
  reason?: 'coffee';
  x: number;
  y: number;
  z: number;
}

/** A player killed their 2nd animal and became THE DEVIL. */
export interface DevilTransformEvent {
  type: 'devil_transform';
  crabId: string;
  name: string;
  x: number;
  y: number;
  z: number;
}

/** A parrot squawking at a gun-exposed player (or idle perch chatter). */
export interface ParrotSquawkEvent {
  type: 'parrot_squawk';
  parrotId: string;
  targetId: string;
  x: number;
  y: number;
  z: number;
}

/** The offshore volcano is waking up: rumble, banner, crater glow. */
export interface VolcanoWarningEvent {
  type: 'volcano_warning';
  x: number;
  y: number;
  z: number;
}

/** Eruption: lava fountain + rocks launched toward the crab island. */
export interface VolcanoEruptionEvent {
  type: 'volcano_eruption';
  x: number;
  y: number;
  z: number;
  rockCount: number;
}

/** A lava rock hit the crab island. */
export interface VolcanoImpactEvent {
  type: 'volcano_impact';
  x: number;
  y: number;
  z: number;
  radius: number;
  concussionRadius: number;
  concussionMs: number;
}

export interface KonamiEvent {
  type: 'konami';
  crabId: string;
  name: string;
  x: number; y: number; z: number;
}

export interface RaveStartEvent {
  type: 'rave_start';
  crabId: string;
  name: string;
  x: number; y: number; z: number;
  durationMs: number;
}

export interface RespectsEvent {
  type: 'respects';
  crabId: string;
  name: string;
  x: number; y: number; z: number;
  /** Paying player's respects total this round. */
  total: number;
}

export interface RoyalFlushEvent {
  type: 'royal_flush';
  crabId: string;
  name: string;
  x: number; y: number; z: number;
  points: number;
}

export type GameEffectEvent =
  | ShotEvent
  | SlashEvent
  | HitEvent
  | KillEvent
  | BuryCompleteEvent
  | BoxLootedEvent
  | SupplyDropEvent
  | SupplyClaimedEvent
  | SmokeCompleteEvent
  | ShotgunPickedEvent
  | SeagullSwoopEvent
  | DodgeEvent
  | ThrowEvent
  | SmokeCloudEvent
  | ExplosionEvent
  | CoconutPickedEvent
  | StreakEvent
  | RoundEndEvent
  | RoundStartEvent
  | FinalMinuteEvent
  | GoldenSpawnEvent
  | TauntEvent
  | KrakenBubblesEvent
  | KrakenWarnEvent
  | KrakenStrikeEvent
  | DevilTransformEvent
  | KarmaEvent
  | ParrotSquawkEvent
  | VolcanoWarningEvent
  | VolcanoEruptionEvent
  | VolcanoImpactEvent
  | KonamiEvent
  | RaveStartEvent
  | RespectsEvent
  | RoyalFlushEvent;

// ---- Proximity voice chat (WebRTC peer mesh) ---------------------------
// Audio flows peer-to-peer and never touches the game server. The
// WebSocket only relays these small signaling messages; the server
// stamps `from` itself (clients cannot spoof it), validates the
// recipient is joined, and caps sizes/rates.
export interface VoiceIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export type VoiceSignalKind = 'offer' | 'answer' | 'ice';

export interface VoiceIceCandidate {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment?: string | null;
}

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      scale: number;
      spawn: { x: number; y: number; z: number };
      onlinePlayers: number;
      npcCount: number;
      /** >0 on initial join: play the cinematic drop for this long. */
      cinematicMs: number;
      /** STUN always; TURN only when the server env configures it. */
      iceServers: VoiceIceServer[];
    }
  | {
      type: 'voice_signal';
      from: string;
      kind: VoiceSignalKind;
      sdp?: string;
      candidate?: VoiceIceCandidate | null;
    }
  | {
      type: 'lobby_info';
      onlinePlayers: number;
      npcCount: number;
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: 'snapshot';
      serverTime: number;
      crabs: CrabSnapshot[];
      animals: AnimalSnapshot[];
      seagulls: PredatorSeagullSnapshot[];
      ammoBoxes: AmmoBoxSnapshot[];
      cigarettePacks: CigarettePackSnapshot[];
      shotgunPickup: ShotgunPickupSnapshot | null;
      coconutPickup: ShotgunPickupSnapshot | null;
      projectiles: ProjectileSnapshot[];
      smokeClouds: SmokeCloudSnapshot[];
      parrots: ParrotSnapshot[];
      volcano: VolcanoSnapshot;
      meme: MemeSnapshot;
  supplyDrop: SupplyDropSnapshot | null;
      round: RoundState;
      roster: RosterEntry[];
      self?: SelfPlayerState;
      leaderboard: LeaderboardEntry[];
      onlinePlayers: number;
    }
  | {
      type: 'events';
      events: GameEffectEvent[];
    };

export type ClientMessage =
  | {
      type: 'join';
      name: string;
      shellIdx?: number;
      hatIdx?: number;
      mutator?: string;
      crabClass?: string;
    }
  | {
      type: 'throw';
      kind: 'smoke' | 'coconut';
      dirX: number;
      dirY: number;
      dirZ: number;
    }
  | {
      type: 'pickup_coconut';
    }
  | {
      // [H] pressed: light the coconut fuse and start aiming. The server
      // starts the 3s cook clock; there is no cancel.
      type: 'coconut_aim_start';
    }
  | {
      // [H] released: throw to the mouse-aimed ground target. Server
      // clamps to the 4-34u ring and solves the previewed arc.
      type: 'coconut_release';
      targetX: number;
      targetZ: number;
    }
  | {
      type: 'taunt';
      tauntIdx: number;
    }
  | {
      // Cinematic join finished (landed or skipped): ends spawn
      // protection early. Server also hard-caps protection by time.
      type: 'cinematic_done';
    }
  | {
      type: 'input';
      x: number;
      y: number;
      z: number;
      rotY: number;
      state: 'idle' | 'walk' | 'jump' | 'roll' | 'cover' | 'parachuting';
    }
  | {
      type: 'shoot';
      originX: number;
      originY: number;
      originZ: number;
      dirX: number;
      dirY: number;
      dirZ: number;
    }
  | {
      type: 'knife';
      dirX: number;
      dirZ: number;
    }
  | {
      type: 'bury_start';
    }
  | {
      type: 'bury_cancel';
    }
  | {
      type: 'loot_start';
      boxId: string;
    }
  | {
      type: 'loot_cancel';
    }
  | { type: 'supply_start' }
  | { type: 'supply_cancel' }
  | { type: 'set_class'; crabClass: string }
  | {
      type: 'smoke_start';
      packId: string;
    }
  | {
      type: 'smoke_cancel';
    }
  | {
      type: 'pickup_shotgun';
    }
  | {
      type: 'burrow';
    }
  | {
      type: 'reload';
    }
  | {
      // Konami code completed client-side; server validates once/round.
      type: 'konami';
    }
  | {
      // [R] pressed three times quickly; server validates wreck
      // proximity + global cooldown before starting the Crab Rave.
      type: 'rave_attempt';
    }
  | {
      // [F] near a recent corpse: pay respects. Server validates the
      // corpse spot, range, and once-per-corpse-per-player.
      type: 'respects';
    }
  | {
      // [E] at the golden toilet: sit for the Royal Flush. Server
      // validates range + once-per-round globally.
      type: 'toilet_sit';
    }
  | {
      type: 'emote';
      emote: 'talk' | 'dig';
    }
  | {
      // WebRTC signaling relay. No `from`: the server stamps the
      // sending socket's player id, so it cannot be spoofed.
      type: 'voice_signal';
      to: string;
      kind: VoiceSignalKind;
      sdp?: string;
      candidate?: VoiceIceCandidate | null;
    }
  | {
      // Push-to-talk held/released (heartbeat while held). Drives the
      // speaking indicator only; audio is peer-to-peer.
      type: 'voice_state';
      speaking: boolean;
    };
