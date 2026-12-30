import { GAME_CONSTANTS } from '../shared/constants.js';
import type { GameEffectEvent, ParrotWire } from '../shared/protocol.js';
import { getTerrainHeight, getWorldLayout } from '../shared/worldData.js';

/**
 * Parrot NPCs: the island's snitches.
 *
 * A handful of parrots perch on palm crowns, big rocks and the shipwreck
 * mast, occasionally flying to a new perch. If a parrot SEES a player
 * with a gun exposed (pistol/shotgun out, within detect radius, smoke
 * breaks line of sight) it flies to orbit that player, squawking loudly,
 * and only lets go once the gun is hidden/buried (or the player dies).
 * Several parrots can mob the same player, phased around the orbit.
 *
 * Parrots are hittable (1 HP): shooting the snitch silences it, but
 * costs -1 karma (2 animal kills = THE DEVIL). A replacement parrot
 * flies in from over the sea after PARROT_RESPAWN_MS.
 */

export interface ParrotPlayerView {
  id: string;
  x: number;
  y: number;
  z: number;
  alive: boolean;
  gunExposed: boolean;
  /** Per-player detect radius (silenced assassin is much smaller). */
  detectRadius?: number;
}

type ParrotState = 'perched' | 'flying' | 'mobbing' | 'dead';

interface Perch {
  x: number;
  y: number;
  z: number;
}

interface Parrot {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  state: ParrotState;
  perchIdx: number;
  targetPerchIdx: number;
  targetPlayerId: string;
  stateTimer: number; // seconds left perched before relocating
  orbitAngle: number;
  orbitPhase: number;
  squawkUntil: number;
  nextSquawkAt: number;
  colorIdx: number;
  flyFromX: number;
  flyFromY: number;
  flyFromZ: number;
  flyT: number;
  flyDur: number;
  respawnAt: number; // dead: when the replacement flies in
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

/** Perch points derived from the deterministic world layout. */
function buildPerches(): Perch[] {
  const layout = getWorldLayout();
  const perches: Perch[] = [];

  // Shipwreck mast top (mast is 9.8 tall centered at local y 6.3).
  const ship = layout.shipwreck;
  perches.push({
    x: ship.x + Math.cos(ship.rotation) * 0.4,
    y: ship.y + 11.0,
    z: ship.z - Math.sin(ship.rotation) * 0.4,
  });
  // Shipwreck bow/stern rails, lower perches.
  for (const off of [-5.2, 4.8]) {
    perches.push({
      x: ship.x + Math.cos(ship.rotation) * off,
      y: ship.y + 3.4,
      z: ship.z - Math.sin(ship.rotation) * off,
    });
  }

  // Palm crowns: trunk leans toward local +X, rotated by tree rotation.
  for (const palm of layout.palms) {
    const leanOffset = palm.height * palm.lean * 0.55;
    perches.push({
      x: palm.x + Math.cos(palm.rotation) * leanOffset,
      y: palm.y + palm.height * 0.94,
      z: palm.z - Math.sin(palm.rotation) * leanOffset,
    });
  }

  // Big rocks only (small ones are crab-height, not parrot perches).
  for (const rock of layout.rocks) {
    if (rock.scaleY < 1.4) continue;
    perches.push({ x: rock.x, y: rock.y + rock.scaleY * 1.32, z: rock.z });
  }

  return perches;
}

export class ParrotManager {
  private parrots: Parrot[] = [];
  private perches: Perch[] = buildPerches();

  constructor(count: number = GAME_CONSTANTS.PARROT_COUNT) {
    // Spread initial parrots across far-apart perches.
    const stride = Math.max(1, Math.floor(this.perches.length / Math.max(1, count)));
    for (let i = 0; i < count; i++) {
      const perchIdx = (i * stride + 3) % this.perches.length;
      const perch = this.perches[perchIdx];
      this.parrots.push({
        id: 'parrot_' + i,
        x: perch.x,
        y: perch.y,
        z: perch.z,
        rotY: Math.random() * Math.PI * 2,
        state: 'perched',
        perchIdx,
        targetPerchIdx: perchIdx,
        targetPlayerId: '',
        stateTimer: 4 + Math.random() * 12,
        orbitAngle: Math.random() * Math.PI * 2,
        orbitPhase: (i / Math.max(1, count)) * Math.PI * 2,
        squawkUntil: 0,
        nextSquawkAt: 0,
        colorIdx: i % 4,
        flyFromX: perch.x,
        flyFromY: perch.y,
        flyFromZ: perch.z,
        flyT: 0,
        flyDur: 1,
        respawnAt: 0,
      });
    }
  }

  private startFlight(parrot: Parrot, perchIdx: number): void {
    const perch = this.perches[perchIdx];
    parrot.state = 'flying';
    parrot.targetPerchIdx = perchIdx;
    parrot.targetPlayerId = '';
    parrot.flyFromX = parrot.x;
    parrot.flyFromY = parrot.y;
    parrot.flyFromZ = parrot.z;
    parrot.flyT = 0;
    const dist = Math.hypot(perch.x - parrot.x, perch.y - parrot.y, perch.z - parrot.z);
    parrot.flyDur = Math.max(0.8, dist / GAME_CONSTANTS.PARROT_FLY_SPEED);
  }

  private nearestPerch(x: number, z: number): number {
    let best = 0;
    let bestSq = Infinity;
    for (let i = 0; i < this.perches.length; i++) {
      const dx = this.perches[i].x - x;
      const dz = this.perches[i].z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = i;
      }
    }
    return best;
  }

  /**
   * Advance all parrots. `losBlocked(x1,z1,x2,z2)` is the smoke-cloud
   * line-of-sight test from the game server. Squawk events are pushed
   * into `events`.
   */
  public update(
    dt: number,
    now: number,
    players: ParrotPlayerView[],
    losBlocked: (x1: number, z1: number, x2: number, z2: number) => boolean,
    events: GameEffectEvent[]
  ): void {

    for (const parrot of this.parrots) {
      if (parrot.state === 'dead') {
        if (now >= parrot.respawnAt) this.respawn(parrot);
        continue;
      }
      // Acquire: any alive player with a gun exposed, in range, seen.
      // (Mobbing parrots stick to their target until the gun is hidden.)
      if (parrot.state !== 'mobbing') {
        for (const player of players) {
          if (!player.alive || !player.gunExposed) continue;
          const dx = player.x - parrot.x;
          const dz = player.z - parrot.z;
          const r = player.detectRadius ?? GAME_CONSTANTS.PARROT_DETECT_RADIUS;
          if (dx * dx + dz * dz > r * r) continue;
          if (losBlocked(parrot.x, parrot.z, player.x, player.z)) continue;
          parrot.state = 'mobbing';
          parrot.targetPlayerId = player.id;
          parrot.nextSquawkAt = now; // squawk immediately on acquire
          break;
        }
      }

      if (parrot.state === 'mobbing') {
        const target = players.find((pl) => pl.id === parrot.targetPlayerId);
        if (!target || !target.alive || !target.gunExposed) {
          // Gun hidden/buried (or player dead/gone): let go, go perch.
          this.startFlight(parrot, this.nearestPerch(parrot.x, parrot.z));
        } else {
          parrot.orbitAngle += dt * 2.3;
          const angle = parrot.orbitAngle + parrot.orbitPhase;
          const desiredX = target.x + Math.cos(angle) * GAME_CONSTANTS.PARROT_ORBIT_RADIUS;
          const desiredZ = target.z + Math.sin(angle) * GAME_CONSTANTS.PARROT_ORBIT_RADIUS;
          const desiredY =
            Math.max(target.y, getTerrainHeight(target.x, target.z)) +
            GAME_CONSTANTS.PARROT_ORBIT_HEIGHT +
            Math.sin(now / 280 + parrot.orbitPhase) * 0.35;
          // Chase the orbit slot, capped so the parrot swoops in rather
          // than teleporting when it first acquires from a perch.
          const dx = desiredX - parrot.x;
          const dy = desiredY - parrot.y;
          const dz = desiredZ - parrot.z;
          const dist = Math.hypot(dx, dy, dz) || 1;
          const step = Math.min(dist, GAME_CONSTANTS.PARROT_FLY_SPEED * 1.35 * dt);
          parrot.x += (dx / dist) * step;
          parrot.y += (dy / dist) * step;
          parrot.z += (dz / dist) * step;
          // Face along the orbit tangent.
          parrot.rotY = lerpAngle(
            parrot.rotY,
            Math.atan2(-Math.sin(angle), Math.cos(angle)),
            Math.min(1, dt * 8)
          );
          if (now >= parrot.nextSquawkAt) {
            parrot.squawkUntil = now + 750;
            parrot.nextSquawkAt =
              now +
              GAME_CONSTANTS.PARROT_SQUAWK_MIN_MS +
              Math.random() *
                (GAME_CONSTANTS.PARROT_SQUAWK_MAX_MS - GAME_CONSTANTS.PARROT_SQUAWK_MIN_MS);
            events.push({
              type: 'parrot_squawk',
              parrotId: parrot.id,
              targetId: target.id,
              x: round2(parrot.x),
              y: round2(parrot.y),
              z: round2(parrot.z),
            });
          }
          continue;
        }
      }

      if (parrot.state === 'flying') {
        const perch = this.perches[parrot.targetPerchIdx];
        parrot.flyT += dt / parrot.flyDur;
        const t = Math.min(1, parrot.flyT);
        const ease = t * t * (3 - 2 * t);
        const prevX = parrot.x;
        const prevZ = parrot.z;
        parrot.x = parrot.flyFromX + (perch.x - parrot.flyFromX) * ease;
        parrot.z = parrot.flyFromZ + (perch.z - parrot.flyFromZ) * ease;
        // Arc up and over between perches.
        parrot.y =
          parrot.flyFromY +
          (perch.y - parrot.flyFromY) * ease +
          Math.sin(t * Math.PI) * 2.4;
        if (Math.hypot(parrot.x - prevX, parrot.z - prevZ) > 0.001) {
          parrot.rotY = lerpAngle(
            parrot.rotY,
            Math.atan2(parrot.x - prevX, parrot.z - prevZ),
            Math.min(1, dt * 6)
          );
        }
        if (t >= 1) {
          parrot.state = 'perched';
          parrot.perchIdx = parrot.targetPerchIdx;
          parrot.x = perch.x;
          parrot.y = perch.y;
          parrot.z = perch.z;
          parrot.stateTimer = 6 + Math.random() * 14;
        }
        continue;
      }

      // Perched: idle, preen, occasionally relocate to another perch.
      parrot.stateTimer -= dt;
      if (parrot.stateTimer <= 0) {
        let next = Math.floor(Math.random() * this.perches.length);
        if (next === parrot.perchIdx) next = (next + 1) % this.perches.length;
        this.startFlight(parrot, next);
      }
    }
  }

  /** Volcano warning: every live parrot abandons its perch/player and
   *  scatters to a far perch, squawking. They re-acquire snitch targets
   *  normally once they land. */
  public scatter(now: number, events: GameEffectEvent[]): void {
    for (const parrot of this.parrots) {
      if (parrot.state === 'dead') continue;
      let next = Math.floor(Math.random() * this.perches.length);
      if (next === parrot.perchIdx) next = (next + 7) % this.perches.length;
      this.startFlight(parrot, next);
      parrot.squawkUntil = now + 900;
      events.push({
        type: 'parrot_squawk',
        parrotId: parrot.id,
        targetId: '',
        x: round2(parrot.x),
        y: round2(parrot.y),
        z: round2(parrot.z),
      });
    }
  }

  /** Live parrots as projectile/knife/blast targets. */
  public getTargets(): Array<{ id: string; x: number; y: number; z: number; colorIdx: number }> {
    return this.parrots
      .filter((p) => p.state !== 'dead')
      .map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z, colorIdx: p.colorIdx }));
  }

  /**
   * Kill a parrot (1 HP, any weapon). Returns its final position/color
   * for the feather burst, or null if already dead/unknown. Mobbing
   * stops immediately (no more squawks); a replacement flies in after
   * PARROT_RESPAWN_MS.
   */
  public killParrot(
    id: string,
    now: number
  ): { x: number; y: number; z: number; colorIdx: number } | null {
    const parrot = this.parrots.find((p) => p.id === id);
    if (!parrot || parrot.state === 'dead') return null;
    parrot.state = 'dead';
    parrot.targetPlayerId = '';
    parrot.squawkUntil = 0;
    parrot.respawnAt = now + GAME_CONSTANTS.PARROT_RESPAWN_MS;
    return { x: parrot.x, y: parrot.y, z: parrot.z, colorIdx: parrot.colorIdx };
  }

  /** Replacement parrot flies in from over the sea to a perch. */
  private respawn(parrot: Parrot): void {
    const perchIdx = Math.floor(Math.random() * this.perches.length);
    const perch = this.perches[perchIdx];
    const len = Math.hypot(perch.x, perch.z) || 1;
    parrot.x = perch.x + (perch.x / len) * 38;
    parrot.z = perch.z + (perch.z / len) * 38;
    parrot.y = perch.y + 16;
    parrot.squawkUntil = 0;
    parrot.nextSquawkAt = 0;
    this.startFlight(parrot, perchIdx);
  }

  public getWireSnapshots(now: number): ParrotWire[] {
    return this.parrots.filter((p) => p.state !== 'dead').map((p) => [
      p.id,
      round2(p.x),
      round2(p.y),
      round2(p.z),
      round2(p.rotY),
      p.state === 'mobbing' ? 2 : p.state === 'flying' ? 1 : 0,
      p.targetPlayerId,
      now < p.squawkUntil ? 1 : 0,
      p.colorIdx,
    ]);
  }
}
