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
  | 'dead';

export type WeaponVisualState = 'hidden' | 'pistol' | 'shotgun' | 'knife';

/** Server-side projectile hit zone on a crab (knife/seagull have no zones). */
export type HitZone = 'head' | 'body' | 'limb';

// ---------------------------------------------------------------------------
// Compact snapshot wire encoding (perf).
//
// A full snapshot is 135 NPCs + players at 20Hz. As keyed JSON objects that
// was ~21KB per snapshot (~414KB/s per client), 96% of it crab objects whose
// keys alone were ~half the bytes. On the wire each crab is therefore a
// positional tuple with enum states as small ints; client/network.ts decodes
// tuples back into the readable CrabSnapshot objects the engine uses, so game
// code never sees the compact form. Server and client ship together, so the
// tuple layout only needs to stay in sync within this file.
//
// CrabWire: [id, x, y, z, rotY, scale, hp, stateIdx, weaponIdx, buryProgress, flags, chatText?]
// flags bit 0: cigarette-buffed (easter egg; cigarette visible in claw).
// maxHp is omitted: it is CRAB_MAX_HP (100) for every crab, NPC and player.
// ---------------------------------------------------------------------------
export const CRAB_STATE_ORDER: CrabActionState[] = [
  'idle', 'walk', 'panic', 'jump', 'roll', 'cover', 'dig', 'talk', 'wade',
  'bury_gun', 'loot_box', 'smoking', 'burrowed', 'knife_slash', 'dead',
];
export const WEAPON_STATE_ORDER: WeaponVisualState[] = ['hidden', 'pistol', 'shotgun', 'knife'];

export type CrabWire = [
  string, number, number, number, number, number, number, number, number, number, number,
  (string | undefined)?,
];
// [id, x, y, z, rotY, available(0|1)] — shipwreck cigarette packs (easter egg)
export type CigarettePackWire = [string, number, number, number, number, number];
// [id, x, y, z, rotY, pitch, phaseIdx(0=dive,1=escape), targetId, targetX, targetZ]
export type SeagullWire = [string, number, number, number, number, number, number, string, number, number];
// [id, x, y, z, rotY]
export type AmmoBoxWire = [string, number, number, number, number];
// [id, name, playerKills, npcKills, score, alive(0|1)]
export type LeaderboardWire = [string, string, number, number, number, number];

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
      }))
    : undefined;
  return {
    type: 'snapshot',
    serverTime: raw.serverTime,
    crabs,
    seagulls,
    ammoBoxes,
    cigarettePacks,
    shotgunPickup: raw.shotgunPickup ?? null,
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
  buryProgress: number;
  /** Easter-egg cigarette buff active: cigarette visible in the claw. */
  smokeBuffed: boolean;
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

export interface ShotgunPickupSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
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
}

export interface ShotEvent {
  type: 'shot';
  shooterId: string;
  weapon: 'pistol' | 'shotgun';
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
  weapon: 'pistol' | 'shotgun' | 'knife' | 'seagull';
  damage: number;
  hpRemaining: number;
  x: number;
  y: number;
  z: number;
  /** Projectile zone that was struck (absent for knife/seagull). */
  zone?: HitZone;
  /** True when a head-zone hit landed (pistol headshot / shotgun head pellet). */
  headshot?: boolean;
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
  weapon: 'pistol' | 'shotgun' | 'knife' | 'seagull';
  /** Killing blow struck the head zone. */
  headshot?: boolean;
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

export type GameEffectEvent =
  | ShotEvent
  | SlashEvent
  | HitEvent
  | KillEvent
  | BuryCompleteEvent
  | BoxLootedEvent
  | SmokeCompleteEvent
  | ShotgunPickedEvent
  | SeagullSwoopEvent
  | DodgeEvent;

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      scale: number;
      spawn: { x: number; y: number; z: number };
      onlinePlayers: number;
      npcCount: number;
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
      seagulls: PredatorSeagullSnapshot[];
      ammoBoxes: AmmoBoxSnapshot[];
      cigarettePacks: CigarettePackSnapshot[];
      shotgunPickup: ShotgunPickupSnapshot | null;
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
    }
  | {
      type: 'input';
      x: number;
      y: number;
      z: number;
      rotY: number;
      state: 'idle' | 'walk' | 'jump' | 'roll' | 'cover';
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
      type: 'emote';
      emote: 'talk' | 'dig';
    };
