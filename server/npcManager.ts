import { COFFEE_SIGH_LINES, CRAB_PANIC_LINES, DEVIL_SCREAMS, GAME_CONSTANTS, isCoffeeMonday, pickCrabLine } from '../shared/constants.js';
import { crabStateIndex } from '../shared/protocol.js';
import type { CrabActionState, CrabWire } from '../shared/protocol.js';
import {
  findSafeBeachSpawn,
  getIslandCoastRadius,
  getWorldLayout,
  getTerrainHeight,
  resolveWorldBoundsAndCollisions,
} from '../shared/worldData.js';

export interface NpcCrab {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  hp: number;
  maxHp: number;
  lastDamagedAt: number;
  state: CrabActionState;
  speed: number;
  targetX: number;
  targetZ: number;
  stateTimer: number;
  panicUntil: number;
  talkPartnerId: string | null;
  chatText?: string;
  chatUntil: number;
  respawnAt: number;
  golden?: boolean;
  /** Scale before golden transformation (restored after). */
  preGoldenScale?: number;
  /** Monday coffee crab (meme egg): one tired NPC by the wreck. */
  coffee?: boolean;
  homeX?: number;
  homeZ?: number;
  sighAt?: number;
}

function randomId(): string {
  return 'c_' + Math.random().toString(36).slice(2, 10);
}

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export class NpcManager {
  public npcs: Map<string, NpcCrab> = new Map();
  // NPCs are created once and respawn in place, so the list never changes;
  // cache it instead of Array.from(map.values()) every tick.
  private npcList: NpcCrab[] = [];
  /** Crab Rave: every NPC dances, nobody flees (set by gameServer). */
  private raving = false;

  constructor(count: number = GAME_CONSTANTS.NPC_COUNT) {
    for (let i = 0; i < count; i++) {
      this.spawnNpc(true);
    }
    this.spawnCoffeeCrab();
    this.npcList = Array.from(this.npcs.values());
  }

  public setRaving(raving: boolean, now: number): void {
    if (raving === this.raving) return;
    this.raving = raving;
    if (!raving) {
      // Music stops: everyone remembers they are prey.
      for (const npc of this.npcList) {
        if (npc.state === 'dance') this.pickNewBehavior(npc, now, false);
      }
    }
  }

  public isRaving(): boolean {
    return this.raving;
  }

  /** The one Monday coffee crab, shuffling around his wreck-side patch. */
  private spawnCoffeeCrab(): NpcCrab {
    const home = getWorldLayout().coffeeHome;
    const npc: NpcCrab = {
      id: 'coffee_crab',
      x: home.x, y: home.y, z: home.z,
      rotY: Math.random() * Math.PI * 2,
      scale: 1.05,
      hp: GAME_CONSTANTS.CRAB_MAX_HP,
      maxHp: GAME_CONSTANTS.CRAB_MAX_HP,
      lastDamagedAt: 0,
      state: 'idle',
      speed: GAME_CONSTANTS.COFFEE_SPEED,
      targetX: home.x, targetZ: home.z,
      stateTimer: 2,
      panicUntil: 0,
      talkPartnerId: null,
      chatUntil: 0,
      respawnAt: 0,
      coffee: true,
      homeX: home.x, homeZ: home.z,
      sighAt: Date.now() + 3000,
    };
    this.npcs.set(npc.id, npc);
    return npc;
  }

  public getCoffeeCrab(): NpcCrab | null {
    return this.npcs.get('coffee_crab') ?? null;
  }

  /** New round: coffee crab clocks back in (even if murdered). */
  public resetCoffeeCrab(now: number): void {
    const npc = this.getCoffeeCrab();
    if (!npc) return;
    const home = getWorldLayout().coffeeHome;
    npc.x = home.x; npc.y = home.y; npc.z = home.z;
    npc.hp = npc.maxHp;
    npc.state = 'idle';
    npc.stateTimer = 2;
    npc.chatText = undefined;
    npc.respawnAt = 0;
    npc.sighAt = now + 3000;
  }

  private spawnNpc(initial: boolean): NpcCrab {
    const pos = findSafeBeachSpawn();
    const scale = randomRange(GAME_CONSTANTS.CRAB_MIN_SCALE, GAME_CONSTANTS.CRAB_MAX_SCALE);
    const id = randomId();

    const npc: NpcCrab = {
      id,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotY: Math.random() * Math.PI * 2,
      scale,
      hp: GAME_CONSTANTS.CRAB_MAX_HP,
      maxHp: GAME_CONSTANTS.CRAB_MAX_HP,
      lastDamagedAt: 0,
      state: 'walk',
      speed: randomRange(GAME_CONSTANTS.NPC_MIN_SPEED, GAME_CONSTANTS.NPC_MAX_SPEED),
      targetX: pos.x,
      targetZ: pos.z,
      stateTimer: initial ? randomRange(0.4, 5.5) : randomRange(2, 6),
      panicUntil: 0,
      talkPartnerId: null,
      chatUntil: 0,
      respawnAt: 0,
    };

    this.pickNewBehavior(npc, Date.now(), initial);
    this.npcs.set(id, npc);
    return npc;
  }

  public damageNpc(
    id: string,
    damage: number,
    now: number,
    fleeFromX?: number,
    fleeFromZ?: number
  ): { npc: NpcCrab; killed: boolean } | null {
    const npc = this.npcs.get(id);
    if (!npc || npc.state === 'dead') return null;

    npc.hp = Math.max(0, npc.hp - damage);
    npc.lastDamagedAt = now;

    if (npc.hp <= 0) {
      this.killNpcInternal(npc, now);
      return { npc, killed: true };
    }

    // Injured NPC panics and scuttles away from the attacker!
    if (npc.talkPartnerId) {
      const partner = this.npcs.get(npc.talkPartnerId);
      if (partner && partner.talkPartnerId === npc.id) {
        partner.talkPartnerId = null;
        partner.state = 'walk';
        partner.stateTimer = 1.5;
      }
      npc.talkPartnerId = null;
    }

    const fleeAngle =
      fleeFromX !== undefined && fleeFromZ !== undefined
        ? Math.atan2(npc.z - fleeFromZ, npc.x - fleeFromX) + randomRange(-0.4, 0.4)
        : Math.random() * Math.PI * 2;
    npc.targetX = npc.x + Math.cos(fleeAngle) * 14;
    npc.targetZ = npc.z + Math.sin(fleeAngle) * 14;
    npc.state = 'walk';
    // Coffee crab flees at coffee speed. He is doing his best.
    npc.speed = npc.coffee
      ? GAME_CONSTANTS.COFFEE_SPEED * 1.3
      : GAME_CONSTANTS.NPC_MAX_SPEED * 1.45;
    npc.stateTimer = 2.6;
    return { npc, killed: false };
  }

  public killNpc(id: string, now: number): NpcCrab | null {
    const npc = this.npcs.get(id);
    if (!npc || npc.state === 'dead') return null;
    npc.hp = 0;
    this.killNpcInternal(npc, now);
    return npc;
  }

  private killNpcInternal(npc: NpcCrab, now: number): void {
    if (npc.talkPartnerId) {
      const partner = this.npcs.get(npc.talkPartnerId);
      if (partner && partner.talkPartnerId === npc.id) {
        partner.talkPartnerId = null;
        partner.state = 'walk';
        partner.stateTimer = 1.5;
      }
      npc.talkPartnerId = null;
    }

    npc.state = 'dead';
    npc.chatText = undefined;
    // Coffee crab respawns next round only (resetCoffeeCrab).
    npc.respawnAt = npc.coffee
      ? Number.MAX_SAFE_INTEGER
      : now + GAME_CONSTANTS.NPC_RESPAWN_DELAY_MS;
  }

  /**
   * Triggers a 3-second chaotic crowd panic among all nearby NPC crabs when a gunshot rings out!
   */
  public triggerPanicNear(originX: number, originZ: number, radius: number, now: number): void {
    if (this.raving) return; // nobody flees during the Crab Rave
    const rSq = radius * radius;
    for (const npc of this.npcs.values()) {
      if (npc.state === 'dead' || npc.coffee) continue; // too tired to panic
      const dx = npc.x - originX;
      const dz = npc.z - originZ;
      if (dx * dx + dz * dz > rSq) continue;

      if (npc.talkPartnerId) {
        const partner = this.npcs.get(npc.talkPartnerId);
        if (partner && partner.talkPartnerId === npc.id) {
          partner.talkPartnerId = null;
        }
        npc.talkPartnerId = null;
      }

      npc.state = 'panic';
      npc.panicUntil = now + GAME_CONSTANTS.PANIC_DURATION_MS;
      npc.speed = GAME_CONSTANTS.NPC_PANIC_SPEED * randomRange(0.85, 1.2);

      // Wildly random scatter direction (partial bias away from shot + chaotic spread)
      const awayAngle = Math.atan2(dz, dx);
      const scatterAngle = Math.random() < 0.45 ? awayAngle + randomRange(-1.2, 1.2) : Math.random() * Math.PI * 2;
      const runDist = randomRange(10, 22);
      npc.targetX = npc.x + Math.cos(scatterAngle) * runDist;
      npc.targetZ = npc.z + Math.sin(scatterAngle) * runDist;
      npc.stateTimer = randomRange(0.4, 0.85); // zig-zag frantically every ~0.6s!

      // ~28% of panicked crabs shout in terror so it feels chaotic without flooding the screen
      if (Math.random() < 0.28) {
        npc.chatText = CRAB_PANIC_LINES[Math.floor(Math.random() * CRAB_PANIC_LINES.length)];
        npc.chatUntil = now + 2200;
      }
    }
  }

  public getRandomAliveNpc(): NpcCrab | null {
    const alive: NpcCrab[] = [];
    for (const npc of this.npcs.values()) {
      if (npc.state !== 'dead' && getTerrainHeight(npc.x, npc.z) > 0.2) {
        alive.push(npc);
      }
    }
    if (alive.length === 0) return null;
    return alive[Math.floor(Math.random() * alive.length)];
  }

  /**
   * Golden crab event: temporarily transforms one existing regular NPC
   * (total NPC count stays 25 including coffee + golden). Falls back
   * to any regular NPC if none are alive on land.
   */
  public spawnGolden(): NpcCrab {
    const candidates = this.npcList.filter(
      (n) => !n.coffee && !n.golden && n.state !== 'dead'
    );
    const npc =
      candidates[Math.floor(Math.random() * candidates.length)] ??
      this.npcList.find((n) => !n.coffee) ??
      this.spawnNpc(false);
    npc.preGoldenScale = npc.scale;
    npc.golden = true;
    npc.scale = 1.12;
    npc.hp = npc.maxHp;
    npc.speed = GAME_CONSTANTS.GOLDEN_SPEED;
    npc.state = 'walk';
    npc.chatText = undefined;
    npc.talkPartnerId = null;
    return npc;
  }

  /** Golden event over (caught or expired): back to a regular NPC. */
  public removeGolden(id: string): void {
    const npc = this.npcs.get(id);
    if (!npc) return;
    npc.golden = false;
    if (npc.preGoldenScale) npc.scale = npc.preGoldenScale;
    npc.preGoldenScale = undefined;
    if (npc.state === 'dead') {
      // Caught: respawn as a regular crab after the normal delay.
      npc.respawnAt = Date.now() + GAME_CONSTANTS.NPC_RESPAWN_DELAY_MS;
    } else {
      npc.state = 'idle';
      npc.stateTimer = 1.5;
    }
  }

  /** Coconut blast stampede: everyone in radius sprints directly away. */
  public triggerStampede(originX: number, originZ: number, radius: number, now: number): void {
    if (this.raving) return; // the beat is stronger than fear
    const rSq = radius * radius;
    for (const npc of this.npcs.values()) {
      if (npc.state === 'dead' || npc.coffee) continue;
      const dx = npc.x - originX;
      const dz = npc.z - originZ;
      const dSq = dx * dx + dz * dz;
      if (dSq > rSq) continue;
      if (npc.talkPartnerId) {
        const partner = this.npcs.get(npc.talkPartnerId);
        if (partner && partner.talkPartnerId === npc.id) partner.talkPartnerId = null;
        npc.talkPartnerId = null;
      }
      const away = Math.atan2(dz, dx) + randomRange(-0.35, 0.35);
      npc.state = 'panic';
      npc.panicUntil = now + GAME_CONSTANTS.PANIC_DURATION_MS + 1200;
      npc.speed = GAME_CONSTANTS.NPC_PANIC_SPEED * randomRange(1.05, 1.35);
      npc.targetX = npc.x + Math.cos(away) * randomRange(16, 26);
      npc.targetZ = npc.z + Math.sin(away) * randomRange(16, 26);
      npc.stateTimer = randomRange(0.7, 1.1);
      if (Math.random() < 0.4) {
        npc.chatText = CRAB_PANIC_LINES[Math.floor(Math.random() * CRAB_PANIC_LINES.length)];
        npc.chatUntil = now + 2200;
      }
    }
  }

  public update(
    dt: number,
    now: number,
    playerPositions: Array<{ x: number; z: number }> = [],
    devilPositions: Array<{ x: number; z: number }> = []
  ): void {
    const npcList = this.npcList;

    for (const npc of npcList) {
      if (npc.chatText && now > npc.chatUntil) {
        npc.chatText = undefined;
      }

      if (npc.state === 'dead') {
        if (npc.golden) continue; // gameServer removes it after the kill
        if (now >= npc.respawnAt) {
          const pos = findSafeBeachSpawn();
          npc.x = pos.x;
          npc.y = pos.y;
          npc.z = pos.z;
          npc.hp = GAME_CONSTANTS.CRAB_MAX_HP;
          npc.maxHp = GAME_CONSTANTS.CRAB_MAX_HP;
          npc.scale = randomRange(GAME_CONSTANTS.CRAB_MIN_SCALE, GAME_CONSTANTS.CRAB_MAX_SCALE);
          npc.rotY = Math.random() * Math.PI * 2;
          npc.chatText = undefined;
          npc.talkPartnerId = null;
          this.pickNewBehavior(npc, now, false);
        }
        continue;
      }

      // Crab Rave: synchronized dance in place (client animates the
      // bounce/claws; server spins them so everyone agrees). Coffee
      // crab dances at half time. Golden crab dances too: free catch.
      if (this.raving) {
        npc.state = 'dance';
        npc.rotY += dt * (npc.coffee ? 1.1 : 2.4);
        npc.y = getTerrainHeight(npc.x, npc.z);
        continue;
      }

      if (npc.coffee) {
        this.updateCoffeeCrab(npc, dt, now);
        continue;
      }

      // Slowly regenerate NPC HP after 18s out of combat so HP bars linger realistically
      if (npc.hp < npc.maxHp && now - npc.lastDamagedAt > 18000) {
        npc.hp = Math.min(npc.maxHp, npc.hp + 4 * dt);
      }

      if (npc.golden) {
        // Golden crab: sprint away from the nearest player, zig-zagging.
        let nearest: { x: number; z: number } | null = null;
        let nearestSq = Infinity;
        for (const pp of playerPositions) {
          const dx = npc.x - pp.x;
          const dz = npc.z - pp.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < nearestSq) {
            nearestSq = dSq;
            nearest = pp;
          }
        }
        npc.stateTimer -= dt;
        if (npc.stateTimer <= 0) {
          npc.stateTimer = randomRange(0.5, 0.9);
          const flee =
            nearest && nearestSq < 38 * 38
              ? Math.atan2(npc.z - nearest.z, npc.x - nearest.x) + randomRange(-0.7, 0.7)
              : Math.random() * Math.PI * 2;
          npc.targetX = npc.x + Math.cos(flee) * 20;
          npc.targetZ = npc.z + Math.sin(flee) * 20;
        }
        const dx = npc.targetX - npc.x;
        const dz = npc.targetZ - npc.z;
        const dist = Math.hypot(dx, dz) || 1;
        npc.state = 'panic';
        npc.speed = GAME_CONSTANTS.GOLDEN_SPEED;
        npc.rotY = lerpAngle(npc.rotY, Math.atan2(dx, dz), Math.min(1, dt * 10));
        const resolved = resolveWorldBoundsAndCollisions(
          npc.x + (dx / dist) * npc.speed * dt,
          npc.z + (dz / dist) * npc.speed * dt,
          GAME_CONSTANTS.CRAB_BASE_RADIUS * npc.scale
        );
        npc.x = resolved.x;
        npc.z = resolved.z;
        npc.y = getTerrainHeight(npc.x, npc.z);
        continue;
      }

      // THE DEVIL: innocent crabs panic-flee a transformed devil on
      // sight (re-triggered while it stays in radius, so they keep
      // running and screaming until it leaves or dies).
      if (devilPositions.length > 0 && !npc.coffee) {
        for (const devil of devilPositions) {
          const ddx = npc.x - devil.x;
          const ddz = npc.z - devil.z;
          if (ddx * ddx + ddz * ddz > GAME_CONSTANTS.DEVIL_FLEE_RADIUS ** 2) continue;
          if (npc.talkPartnerId) {
            const partner = this.npcs.get(npc.talkPartnerId);
            if (partner && partner.talkPartnerId === npc.id) partner.talkPartnerId = null;
            npc.talkPartnerId = null;
          }
          const away = Math.atan2(ddz, ddx) + randomRange(-0.45, 0.45);
          npc.state = 'panic';
          npc.panicUntil = now + GAME_CONSTANTS.PANIC_DURATION_MS;
          npc.speed = GAME_CONSTANTS.NPC_PANIC_SPEED * randomRange(0.95, 1.25);
          npc.targetX = npc.x + Math.cos(away) * randomRange(14, 24);
          npc.targetZ = npc.z + Math.sin(away) * randomRange(14, 24);
          npc.stateTimer = randomRange(0.5, 0.9);
          if (Math.random() < 0.3) {
            npc.chatText = DEVIL_SCREAMS[Math.floor(Math.random() * DEVIL_SCREAMS.length)];
            npc.chatUntil = now + 2200;
          }
          break;
        }
      }

      npc.stateTimer -= dt;

      if (npc.state === 'panic') {
        if (now >= npc.panicUntil) {
          this.pickNewBehavior(npc, now, false);
          continue;
        }

        const dx = npc.targetX - npc.x;
        const dz = npc.targetZ - npc.z;
        const dist = Math.hypot(dx, dz);

        // Frequently dart in fresh chaotic random directions for realistic crowd pandemonium!
        if (dist < 1.2 || npc.stateTimer <= 0) {
          const randAngle = Math.random() * Math.PI * 2;
          const runDist = randomRange(8, 20);
          npc.targetX = npc.x + Math.cos(randAngle) * runDist;
          npc.targetZ = npc.z + Math.sin(randAngle) * runDist;
          npc.stateTimer = randomRange(0.45, 0.95);
        } else {
          const desiredYaw = Math.atan2(dx, dz);
          npc.rotY = lerpAngle(npc.rotY, desiredYaw, Math.min(1, dt * 13));
          const moveStep = npc.speed * dt;
          const nextX = npc.x + (dx / dist) * moveStep;
          const nextZ = npc.z + (dz / dist) * moveStep;
          const resolved = resolveWorldBoundsAndCollisions(
            nextX,
            nextZ,
            GAME_CONSTANTS.CRAB_BASE_RADIUS * npc.scale
          );
          npc.x = resolved.x;
          npc.z = resolved.z;
          npc.y = getTerrainHeight(npc.x, npc.z);
        }
      } else if (npc.state === 'walk' || npc.state === 'wade') {
        const dx = npc.targetX - npc.x;
        const dz = npc.targetZ - npc.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.7 || npc.stateTimer <= 0) {
          if (npc.state === 'wade' && getTerrainHeight(npc.x, npc.z) < 0.15) {
            npc.state = 'idle';
            npc.stateTimer = randomRange(2.5, 5.5);
          } else {
            this.pickNewBehavior(npc, now, false);
          }
        } else {
          const desiredYaw = Math.atan2(dx, dz);
          npc.rotY = lerpAngle(npc.rotY, desiredYaw, Math.min(1, dt * 6));
          const moveStep = npc.speed * dt;
          const nextX = npc.x + (dx / dist) * moveStep;
          const nextZ = npc.z + (dz / dist) * moveStep;
          const resolved = resolveWorldBoundsAndCollisions(
            nextX,
            nextZ,
            GAME_CONSTANTS.CRAB_BASE_RADIUS * npc.scale
          );
          npc.x = resolved.x;
          npc.z = resolved.z;
          npc.y = getTerrainHeight(npc.x, npc.z);

          if (npc.state === 'walk' && Math.random() < dt * 0.25) {
            this.tryStartConversation(npc, npcList, now);
          }
        }
      } else if (npc.state === 'talk') {
        const partner = npc.talkPartnerId ? this.npcs.get(npc.talkPartnerId) : null;
        if (partner && partner.state === 'talk') {
          const desiredYaw = Math.atan2(partner.x - npc.x, partner.z - npc.z);
          npc.rotY = lerpAngle(npc.rotY, desiredYaw, Math.min(1, dt * 7));
        }
        if (npc.stateTimer <= 0) {
          npc.talkPartnerId = null;
          this.pickNewBehavior(npc, now, false);
        }
      } else if (npc.state === 'dig' || npc.state === 'idle') {
        npc.y = getTerrainHeight(npc.x, npc.z);
        if (npc.stateTimer <= 0) {
          this.pickNewBehavior(npc, now, false);
        }
      }
    }
  }

  /**
   * Monday coffee crab: shuffles in a small patch by the wreck at half
   * speed (quarter on Mondays), sighing in bubbles. Never panics,
   * never converses, never leaves home. Protect him.
   */
  private updateCoffeeCrab(npc: NpcCrab, dt: number, now: number): void {
    if (npc.hp < npc.maxHp && now - npc.lastDamagedAt > 18000) {
      npc.hp = Math.min(npc.maxHp, npc.hp + 4 * dt);
    }
    if (now >= (npc.sighAt ?? 0)) {
      npc.chatText = COFFEE_SIGH_LINES[Math.floor(Math.random() * COFFEE_SIGH_LINES.length)];
      npc.chatUntil = now + 2600;
      npc.sighAt = now + 6000 + Math.random() * 5000;
    }
    const monday = isCoffeeMonday(now);
    npc.speed = monday ? GAME_CONSTANTS.COFFEE_MONDAY_SPEED : GAME_CONSTANTS.COFFEE_SPEED;
    npc.stateTimer -= dt;
    const dx = npc.targetX - npc.x;
    const dz = npc.targetZ - npc.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.6 || npc.stateTimer <= 0) {
      if (npc.state === 'walk' && Math.random() < 0.55) {
        npc.state = 'idle'; // standing, staring into the middle distance
        npc.stateTimer = randomRange(2.5, monday ? 7 : 5);
      } else {
        const a = Math.random() * Math.PI * 2;
        const r = randomRange(1.5, 6);
        npc.targetX = (npc.homeX ?? npc.x) + Math.cos(a) * r;
        npc.targetZ = (npc.homeZ ?? npc.z) + Math.sin(a) * r;
        npc.state = 'walk';
        npc.stateTimer = randomRange(4, 9);
      }
      npc.y = getTerrainHeight(npc.x, npc.z);
      return;
    }
    npc.state = 'walk';
    npc.rotY = lerpAngle(npc.rotY, Math.atan2(dx, dz), Math.min(1, dt * 3));
    const resolved = resolveWorldBoundsAndCollisions(
      npc.x + (dx / dist) * npc.speed * dt,
      npc.z + (dz / dist) * npc.speed * dt,
      GAME_CONSTANTS.CRAB_BASE_RADIUS * npc.scale
    );
    npc.x = resolved.x;
    npc.z = resolved.z;
    npc.y = getTerrainHeight(npc.x, npc.z);
  }

  private tryStartConversation(npc: NpcCrab, allNpcs: NpcCrab[], now: number): void {
    for (const other of allNpcs) {
      if (other.id === npc.id) continue;
      if (other.state !== 'walk' && other.state !== 'idle') continue;
      // Squared-distance reject avoids Math.hypot in this O(n) scan.
      const dx = other.x - npc.x;
      if (dx > 3.6 || dx < -3.6) continue;
      const dz = other.z - npc.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 1.69 && dSq < 12.96) {
        const duration = randomRange(3.2, 5.4);
        npc.state = 'talk';
        npc.stateTimer = duration;
        npc.talkPartnerId = other.id;
        npc.chatText = pickCrabLine();
        npc.chatUntil = now + GAME_CONSTANTS.CHAT_BUBBLE_DURATION_MS;

        other.state = 'talk';
        other.stateTimer = duration;
        other.talkPartnerId = npc.id;
        other.chatText = pickCrabLine();
        other.chatUntil = now + GAME_CONSTANTS.CHAT_BUBBLE_DURATION_MS + 600;
        return;
      }
    }
  }

  private pickNewBehavior(npc: NpcCrab, now: number, initial: boolean): void {
    const roll = Math.random();
    const curHeight = getTerrainHeight(npc.x, npc.z);

    if (curHeight < 0.1 && roll < 0.72) {
      const angleToCenter = Math.atan2(-npc.z, -npc.x) + randomRange(-0.8, 0.8);
      const dist = randomRange(10, 28);
      npc.targetX = npc.x + Math.cos(angleToCenter) * dist;
      npc.targetZ = npc.z + Math.sin(angleToCenter) * dist;
      npc.state = 'walk';
      npc.speed = randomRange(GAME_CONSTANTS.NPC_MIN_SPEED, GAME_CONSTANTS.NPC_MAX_SPEED);
      npc.stateTimer = randomRange(3.5, 7.5);
      return;
    }

    if (roll < 0.52) {
      const angle = Math.random() * Math.PI * 2;
      const step = randomRange(6, 24);
      let tx = npc.x + Math.cos(angle) * step;
      let tz = npc.z + Math.sin(angle) * step;
      if (getTerrainHeight(tx, tz) < 0.2) {
        const safe = findSafeBeachSpawn();
        tx = safe.x;
        tz = safe.z;
      }
      npc.targetX = tx;
      npc.targetZ = tz;
      npc.state = 'walk';
      npc.speed = randomRange(GAME_CONSTANTS.NPC_MIN_SPEED, GAME_CONSTANTS.NPC_MAX_SPEED);
      npc.stateTimer = randomRange(3.0, 7.5);
    } else if (roll < 0.7) {
      npc.state = 'dig';
      npc.stateTimer = randomRange(2.8, 5.8);
    } else if (roll < 0.85) {
      const angle = Math.atan2(npc.z, npc.x) + randomRange(-0.55, 0.55);
      const coastR = getIslandCoastRadius(angle);
      const shoreDist = coastR * randomRange(0.98, 1.07);
      npc.targetX = Math.cos(angle) * shoreDist;
      npc.targetZ = Math.sin(angle) * shoreDist;
      npc.state = 'wade';
      npc.speed = randomRange(GAME_CONSTANTS.NPC_MIN_SPEED, GAME_CONSTANTS.NPC_MAX_SPEED);
      npc.stateTimer = randomRange(5.0, 10.0);
    } else {
      npc.state = 'idle';
      npc.stateTimer = randomRange(1.8, 4.2);
      if (!initial && Math.random() < 0.35) {
        npc.chatText = pickCrabLine();
        npc.chatUntil = now + GAME_CONSTANTS.CHAT_BUBBLE_DURATION_MS;
      }
    }
  }

  /** Compact wire tuples directly (see shared/protocol.ts), no temp objects. */
  public getWireSnapshots(): CrabWire[] {
    const out: CrabWire[] = [];
    for (const npc of this.npcList) {
      if (npc.state === 'dead') continue;
      // weaponIdx 0 = hidden, buryProgress 0: NPCs never carry guns.
      const wire: CrabWire = [
        npc.id, round2(npc.x), round2(npc.y), round2(npc.z), round2(npc.rotY),
        round2(npc.scale), Math.round(npc.hp), crabStateIndex(npc.state), 0, 0,
        (npc.golden ? 4 : 0) | (npc.coffee ? 32768 : 0), // bit2 golden, bit15 coffee
      ];
      if (npc.chatText) wire.push(npc.chatText);
      out.push(wire);
    }
    return out;
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
