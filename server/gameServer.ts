import type { WebSocket } from 'ws';
import { GAME_CONSTANTS, pickCrabLine } from '../shared/constants.js';
import { crabStateIndex, weaponStateIndex } from '../shared/protocol.js';
import type {
  AmmoBoxWire,
  CigarettePackWire,
  ClientMessage,
  CrabActionState,
  CrabWire,
  GameEffectEvent,
  HitZone,
  LeaderboardEntry,
  LeaderboardWire,
  SeagullWire,
  SelfPlayerState,
  ServerMessage,
  ShotgunPickupSnapshot,
  WeaponVisualState,
} from '../shared/protocol.js';
import {
  findSafeBeachSpawn,
  getCoverTypeAt,
  getTerrainHeight,
  getWorldLayout,
  resolveWorldBoundsAndCollisions,
} from '../shared/worldData.js';
import { NpcManager } from './npcManager.js';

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

  // Last leaderboard version this client received; leaderboard is only
  // re-sent when it changes (it was ~90B x 20Hz x every client before).
  sentLeaderboardVersion: number;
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

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Seagull strike damage: full HP -> left at SEAGULL_HP_REMAINING_PERCENT
 * of max (100 -> 10); anything below full HP -> lethal.
 */
export function seagullStrikeDamage(hp: number, maxHp: number): number {
  if (hp >= maxHp) {
    return Math.round(hp - (maxHp * GAME_CONSTANTS.SEAGULL_HP_REMAINING_PERCENT) / 100);
  }
  return Math.ceil(hp);
}

export class GameServer {
  private npcManager: NpcManager;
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
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private lastTickTime = Date.now();

  constructor() {
    this.npcManager = new NpcManager(GAME_CONSTANTS.NPC_COUNT);
    this.initAmmoBoxes();
    this.spawnShotgunPickup();
    this.startLoop();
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
      sentLeaderboardVersion: -1,
    };

    this.clients.set(ws, entity);
    this.playersById.set(id, entity);

    this.send(ws, {
      type: 'lobby_info',
      onlinePlayers: this.getJoinedPlayerCount(),
      npcCount: GAME_CONSTANTS.NPC_COUNT,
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
    switch (msg.type) {
      case 'join': {
        player.name = sanitizeName(msg.name);
        player.joined = true;
        this.spawnPlayer(player);
        this.send(player.ws, {
          type: 'welcome',
          playerId: player.id,
          scale: round2(player.scale),
          spawn: { x: round2(player.x), y: round2(player.y), z: round2(player.z) },
          onlinePlayers: this.getJoinedPlayerCount(),
          npcCount: GAME_CONSTANTS.NPC_COUNT,
        });
        break;
      }

      case 'input': {
        if (!player.joined || !player.alive) return;

        // Strictly immobilized while holding E to bury/loot/smoke OR burrowed!
        if (this.isChanneling(player) || now < player.burrowUntil) {
          player.x = player.buryAnchorX;
          player.z = player.buryAnchorZ;
          player.y = getTerrainHeight(player.x, player.z);
          player.state =
            now < player.burrowUntil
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
        const speedCap =
          GAME_CONSTANTS.ROLL_SPEED *
            (this.isSmokeBuffed(player, now) ? GAME_CONSTANTS.SMOKE_SPEED_MULTIPLIER : 1) +
          6; // knockback shove headroom
        const maxStep = (speedCap * elapsedMs) / 1000 + 0.35;
        let targetX = msg.x;
        let targetZ = msg.z;
        if (stepDist > maxStep && stepDist > 0.001) {
          targetX = player.x + (dx / stepDist) * maxStep;
          targetZ = player.z + (dz / stepDist) * maxStep;
        }

        const resolved = resolveWorldBoundsAndCollisions(
          targetX,
          targetZ,
          GAME_CONSTANTS.CRAB_BASE_RADIUS * player.scale
        );
        const groundY = getTerrainHeight(resolved.x, resolved.z);

        player.x = resolved.x;
        player.z = resolved.z;
        player.y = Math.max(groundY, Math.min(groundY + 4.5, msg.y));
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

        if (player.emoteType === 'dig' && now < player.emoteUntil) {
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
        if (player.weapon !== 'pistol' && player.weapon !== 'shotgun') return;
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
        this.nextShotgunSpawnAt = now + GAME_CONSTANTS.SHOTGUN_RESPAWN_MS;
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
        player.weapon = 'pistol';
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

  /** Any hold-E channel (bury / loot / smoke) immobilizes and blocks actions. */
  private isChanneling(player: PlayerEntity): boolean {
    return player.buryStartAt !== null || player.lootStartAt !== null || player.smokeStartAt !== null;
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

  private spawnPlayer(player: PlayerEntity): void {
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
    player.state = 'idle';
    player.weapon = 'hidden';
    player.ammo = GAME_CONSTANTS.PISTOL_MAG_SIZE;
    player.maxAmmo = GAME_CONSTANTS.PISTOL_MAG_SIZE;
    player.clips = GAME_CONSTANTS.PISTOL_INITIAL_CLIPS;
    player.reloadStartAt = null;
    player.shotgunAmmo = 0;
    player.buryStartAt = null;
    player.lootStartAt = null;
    player.lootBoxId = null;
    player.smokeStartAt = null;
    player.smokePackId = null;
    player.smokeBuffUntil = 0;
    player.lastInputAt = 0;
    player.burrowUntil = 0;
    player.burrowCooldownUntil = 0;
    player.emptyPistolHideAt = 0;
    player.knifeVisibleUntil = 0;
    player.emoteType = null;
    player.chatText = undefined;
  }

  private handleShoot(
    shooter: PlayerEntity,
    msg: Extract<ClientMessage, { type: 'shoot' }>,
    now: number
  ): void {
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
    if (now - shooter.lastShotAt < GAME_CONSTANTS.PISTOL_COOLDOWN_MS) return;

    shooter.lastShotAt = now;
    shooter.ammo -= 1;
    shooter.weapon = 'pistol';
    shooter.emoteType = null;
    shooter.rotY = Math.atan2(dx, dz);

    // Only auto-hide the empty pistol if completely out of clips too; otherwise wait for [R] reload or [E] bury!
    if (shooter.ammo === 0 && shooter.clips === 0) {
      shooter.emptyPistolHideAt = now + 950;
    }

    const ox = shooter.x + dx * 0.7;
    const oy = shooter.y + 0.65 * shooter.scale;
    const oz = shooter.z + dz * 0.7;

    const rayRes = this.castProjectileRay(shooter.id, ox, oy, oz, dx, dy, dz, GAME_CONSTANTS.PISTOL_RANGE);

    // Send nearby NPC crabs into 3-second chaotic panic mode!
    this.npcManager.triggerPanicNear(shooter.x, shooter.z, GAME_CONSTANTS.PANIC_RADIUS_PISTOL, now);

    this.pendingEvents.push({
      type: 'shot',
      shooterId: shooter.id,
      weapon: 'pistol',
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
        zone === 'head'
          ? GAME_CONSTANTS.PISTOL_HEADSHOT_DAMAGE
          : zone === 'limb'
            ? GAME_CONSTANTS.PISTOL_LIMB_DAMAGE
            : GAME_CONSTANTS.PISTOL_DAMAGE;
      this.applyProjectileDamage(shooter, rayRes.hitTarget, dmg, 'pistol', dx, dy, dz, now, zone);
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
        target: { type: 'player'; entity: PlayerEntity } | { type: 'npc'; id: string };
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
    hitTarget: { type: 'player'; entity: PlayerEntity } | { type: 'npc'; id: string } | null;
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

    let closestT = maxDist;
    let hitTarget: { type: 'player'; entity: PlayerEntity } | { type: 'npc'; id: string } | null =
      null;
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
      return best;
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
    hitTarget: { type: 'player'; entity: PlayerEntity } | { type: 'npc'; id: string },
    dmg: number,
    weapon: 'pistol' | 'shotgun',
    dx: number,
    dy: number,
    dz: number,
    now: number,
    zone: HitZone = 'body',
    headshot: boolean = zone === 'head'
  ): void {
    if (hitTarget.type === 'player') {
      this.damagePlayer(
        hitTarget.entity, dmg, shooter.id, shooter.name, weapon, dx, dy, dz, now, shooter,
        zone, headshot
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
          shooter.npcKills += 1;
          shooter.score += GAME_CONSTANTS.NPC_KILL_POINTS;
          this.pendingEvents.push({
            type: 'kill',
            victimId: res.npc.id,
            victimIsPlayer: false,
            victimScale: round2(res.npc.scale),
            killerId: shooter.id,
            killerName: shooter.name,
            weapon,
            headshot,
            x: round2(res.npc.x),
            y: round2(res.npc.y),
            z: round2(res.npc.z),
            dirX: round2(dx),
            dirY: round2(dy),
            dirZ: round2(dz),
          });
        }
      }
    }
  }

  private handleKnife(attacker: PlayerEntity, rawDx: number, rawDz: number, now: number): void {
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

    if (attacker.weapon !== 'pistol' && attacker.weapon !== 'shotgun') {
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
    let bestTarget:
      | { type: 'player'; entity: PlayerEntity }
      | { type: 'npc'; id: string }
      | null = null;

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

    if (!bestTarget) {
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

    if (bestTarget) {
      // Knife deals 34 damage -> 3 hits to kill!
      const dmg = GAME_CONSTANTS.KNIFE_DAMAGE;
      if (bestTarget.type === 'player') {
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
            attacker.npcKills += 1;
            attacker.score += GAME_CONSTANTS.NPC_KILL_POINTS;
            this.pendingEvents.push({
              type: 'kill',
              victimId: res.npc.id,
              victimIsPlayer: false,
              victimScale: round2(res.npc.scale),
              killerId: attacker.id,
              killerName: attacker.name,
              weapon: 'knife',
              x: round2(res.npc.x),
              y: round2(res.npc.y),
              z: round2(res.npc.z),
              dirX: round2(dx),
              dirY: 0.25,
              dirZ: round2(dz),
            });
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
    weapon: 'pistol' | 'shotgun' | 'knife' | 'seagull',
    dirX: number,
    dirY: number,
    dirZ: number,
    now: number,
    killerPlayer?: PlayerEntity,
    zone?: HitZone,
    headshot?: boolean
  ): void {
    if (!victim.alive) return;
    this.cancelSmokeChannel(victim); // getting shot interrupts smoking
    victim.hp = Math.max(0, victim.hp - damage);
    victim.lastDamagedAt = now;

    this.pendingEvents.push({
      type: 'hit',
      victimId: victim.id,
      victimIsPlayer: true,
      attackerId,
      weapon,
      damage,
      hpRemaining: Math.round(victim.hp),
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
      victim.reloadStartAt = null;
      victim.respawnAt = now + GAME_CONSTANTS.RESPAWN_DELAY_MS;

      if (killerPlayer) {
        killerPlayer.playerKills += 1;
        killerPlayer.score += GAME_CONSTANTS.PLAYER_KILL_POINTS;
      }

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
   * A strike leaves a full-HP player at 10 HP and kills a wounded one.
   */
  private updatePredatorSeagulls(now: number): void {
    if (now >= this.nextSeagullAt && this.seagulls.length < 2) {
      this.spawnPredatorSeagull(now);
      const interval =
        GAME_CONSTANTS.SEAGULL_MIN_INTERVAL_MS +
        Math.random() *
          (GAME_CONSTANTS.SEAGULL_MAX_INTERVAL_MS - GAME_CONSTANTS.SEAGULL_MIN_INTERVAL_MS);
      this.nextSeagullAt = now + interval;
    }

    for (let i = this.seagulls.length - 1; i >= 0; i--) {
      const g = this.seagulls[i];

      if (g.phase === 'dive') {
        const t = Math.min(1, (now - g.phaseStartedAt) / GAME_CONSTANTS.SEAGULL_DIVE_MS);

        // Gently track moving target during the first 60% of dive, then lock strike spot so players can dodge!
        if (t < 0.6) {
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
              } else if (p.state === 'roll') {
                // Clutch dodge-roll evaded the seagull strike!
                dodgedByBurrow = true;
                this.pendingEvents.push({
                  type: 'dodge',
                  crabId: p.id,
                  x: round2(p.x),
                  y: round2(p.y),
                  z: round2(p.z),
                });
              } else {
                const dist = Math.hypot(p.x - g.targetX, p.z - g.targetZ);
                if (dist <= GAME_CONSTANTS.SEAGULL_STRIKE_RADIUS) {
                  // Full HP -> left at 10 HP; below 100 HP -> dead.
                  const dmg = seagullStrikeDamage(p.hp, p.maxHp);
                  this.damagePlayer(
                    p, dmg, g.id, 'Wild Seagull', 'seagull',
                    strikeDirX, 0.65, strikeDirZ, now
                  );
                }
              }
            }
          } else {
            const killed = this.npcManager.killNpc(g.targetId, now);
            if (killed) {
              this.pendingEvents.push({
                type: 'kill',
                victimId: killed.id,
                victimIsPlayer: false,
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
    const alivePlayers = Array.from(this.playersById.values()).filter((p) => p.joined && p.alive);
    const playerChance = Math.min(
      GAME_CONSTANTS.SEAGULL_PLAYER_CHANCE_MAX,
      GAME_CONSTANTS.SEAGULL_PLAYER_CHANCE +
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
      const p = alivePlayers[Math.floor(Math.random() * alivePlayers.length)];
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

  private tick(dt: number, now: number): void {
    this.npcManager.update(dt, now);
    this.updatePredatorSeagulls(now);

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

      if (!player.alive) {
        if (now >= player.respawnAt) {
          this.spawnPlayer(player);
        }
        continue;
      }

      // Slower tactical health regeneration (quicker when taking cover behind rocks or plants!)
      const cover = getCoverTypeAt(player.x, player.z);
      const regenDelay =
        cover !== 'none' ? GAME_CONSTANTS.REGEN_COVER_DELAY_MS : GAME_CONSTANTS.REGEN_DELAY_MS;
      const regenRate =
        cover !== 'none' ? GAME_CONSTANTS.REGEN_COVER_HP_PER_SEC : GAME_CONSTANTS.REGEN_HP_PER_SEC;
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
        if (now - player.reloadStartAt >= GAME_CONSTANTS.PISTOL_RELOAD_MS) {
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
          player.clips += GAME_CONSTANTS.AMMO_BOX_CLIPS_GAIN;
          this.pendingEvents.push({
            type: 'box_looted',
            crabId: player.id,
            x: round2(box.x),
            y: round2(box.y),
            z: round2(box.z),
          });
        }
      }

      // Easter egg: 3-second smoke channel completion -> 15s buff. The pack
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
          (player.weapon === 'pistol' && player.ammo === 0 && player.clips === 0) ||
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
    // objects, which matters at 136 crabs x 20Hz x every connected client.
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
        this.isSmokeBuffed(player, now) ? 1 : 0, // flags bit 0: cigarette buff
      ];
      if (player.chatText) wire.push(player.chatText);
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
      e.id, e.name, e.playerKills, e.npcKills, e.score, e.alive ? 1 : 0,
    ]);
    const leaderboardJson = JSON.stringify(leaderboardWire);
    if (leaderboardJson !== this.lastLeaderboardJson) {
      this.lastLeaderboardJson = leaderboardJson;
      this.leaderboardVersion++;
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
      `,"seagulls":${JSON.stringify(seagulls)},"ammoBoxes":${JSON.stringify(ammoBoxes)}` +
      `,"cigarettePacks":${JSON.stringify(cigarettePacks)}` +
      `,"shotgunPickup":${JSON.stringify(shotgunPickup)},"onlinePlayers":${onlinePlayers},"self":`;
    const snapshotTailWithLeaderboard = `,"leaderboard":${leaderboardJson}}`;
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
                ? Math.min(1, (now - player.reloadStartAt) / GAME_CONSTANTS.PISTOL_RELOAD_MS)
                : 0,
            shotgunAmmo: player.shotgunAmmo,
            weapon: player.weapon,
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
          }
        : undefined;

      const includeLeaderboard =
        player.sentLeaderboardVersion !== this.leaderboardVersion;
      if (includeLeaderboard) {
        player.sentLeaderboardVersion = this.leaderboardVersion;
      }
      this.sendRaw(
        player.ws,
        snapshotHead +
          JSON.stringify(selfState ?? null) +
          (includeLeaderboard ? snapshotTailWithLeaderboard : snapshotTail)
      );
    }
  }

  private getJoinedPlayerCount(): number {
    let count = 0;
    for (const p of this.playersById.values()) {
      if (p.joined) count++;
    }
    return count;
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
