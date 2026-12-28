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
  | 'burrowed'
  | 'knife_slash'
  | 'dead';

export type WeaponVisualState = 'hidden' | 'pistol' | 'shotgun' | 'knife';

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
