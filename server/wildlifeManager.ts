import { GAME_CONSTANTS } from '../shared/constants.js';
import {
  ANIMAL_KIND_ORDER,
  ANIMAL_STATE_ORDER,
  type AnimalKind,
  type AnimalState,
  type AnimalWire,
} from '../shared/protocol.js';
import {
  getIslandCoastRadius,
  getTerrainHeight,
  resolveWorldBoundsAndCollisions,
} from '../shared/worldData.js';

interface AnimalDef {
  count: number;
  hp: number;
  speed: number;
  fleeMult: number;
  radius: number;
  /** Projectile hit sphere: center height above ground + radius. */
  hitHeight: number;
  hitRadius: number;
  minY: number;
  maxY: number;
  coastMin: number;
  coastMax: number;
  wanderMin: number;
  wanderMax: number;
  pauseMin: number;
  pauseMax: number;
}

/**
 * Habitats: sea turtles crawl the tideline & shallows, sand snakes slither
 * through the dunes and bluff grass, iguanas dart between sunny rocks.
 */
export const ANIMAL_DEFS: Record<AnimalKind, AnimalDef> = {
  turtle: {
    count: 10, hp: 45, speed: 0.7, fleeMult: 1, radius: 0.55,
    hitHeight: 0.28, hitRadius: 0.62, minY: -0.4, maxY: 1.0,
    coastMin: 0.86, coastMax: 1.05, wanderMin: 3, wanderMax: 8, pauseMin: 2.5, pauseMax: 7,
  },
  snake: {
    count: 7, hp: 30, speed: 1.6, fleeMult: 2.3, radius: 0.35,
    hitHeight: 0.14, hitRadius: 0.55, minY: 1.0, maxY: 8,
    coastMin: 0.1, coastMax: 0.82, wanderMin: 4, wanderMax: 11, pauseMin: 1.5, pauseMax: 4.5,
  },
  iguana: {
    count: 9, hp: 30, speed: 2.5, fleeMult: 2.2, radius: 0.4,
    hitHeight: 0.2, hitRadius: 0.5, minY: 0.5, maxY: 8,
    coastMin: 0.15, coastMax: 0.92, wanderMin: 3, wanderMax: 10, pauseMin: 2.5, pauseMax: 8,
  },
};

export interface WildAnimal {
  id: string;
  kind: AnimalKind;
  x: number;
  y: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  state: AnimalState;
  alive: boolean;
  targetX: number;
  targetZ: number;
  timer: number;
  respawnAt: number;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export class WildlifeManager {
  public readonly animals: Map<string, WildAnimal> = new Map();

  constructor() {
    for (const kind of ANIMAL_KIND_ORDER) {
      for (let i = 0; i < ANIMAL_DEFS[kind].count; i++) {
        this.spawn(kind);
      }
    }
  }

  private inHabitat(kind: AnimalKind, x: number, z: number): boolean {
    const def = ANIMAL_DEFS[kind];
    const y = getTerrainHeight(x, z);
    return y >= def.minY && y <= def.maxY;
  }

  private randomHabitatPoint(kind: AnimalKind): { x: number; z: number } {
    const def = ANIMAL_DEFS[kind];
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = getIslandCoastRadius(a) * rand(def.coastMin, def.coastMax);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (this.inHabitat(kind, x, z)) return { x, z };
    }
    return { x: 0, z: 0 };
  }

  private surfaceY(kind: AnimalKind, x: number, z: number): number {
    const g = getTerrainHeight(x, z);
    // Turtles swim at the surface when the tide covers them.
    return kind === 'turtle' ? Math.max(g, -0.12) : g;
  }

  private spawn(kind: AnimalKind): WildAnimal {
    const p = this.randomHabitatPoint(kind);
    const def = ANIMAL_DEFS[kind];
    const animal: WildAnimal = {
      id: 'a_' + Math.random().toString(36).slice(2, 9),
      kind,
      x: p.x,
      y: this.surfaceY(kind, p.x, p.z),
      z: p.z,
      rotY: Math.random() * Math.PI * 2,
      hp: def.hp,
      maxHp: def.hp,
      state: 'idle',
      alive: true,
      targetX: p.x,
      targetZ: p.z,
      timer: rand(0.5, def.pauseMax),
      respawnAt: 0,
    };
    this.animals.set(animal.id, animal);
    return animal;
  }

  private pickWanderTarget(a: WildAnimal): void {
    const def = ANIMAL_DEFS[a.kind];
    for (let i = 0; i < 12; i++) {
      const ang = Math.random() * Math.PI * 2;
      const d = rand(def.wanderMin, def.wanderMax);
      const tx = a.x + Math.cos(ang) * d;
      const tz = a.z + Math.sin(ang) * d;
      if (this.inHabitat(a.kind, tx, tz)) {
        a.targetX = tx;
        a.targetZ = tz;
        return;
      }
    }
    const p = this.randomHabitatPoint(a.kind);
    a.targetX = p.x;
    a.targetZ = p.z;
  }

  public update(dt: number, now: number): void {
    for (const a of this.animals.values()) {
      if (!a.alive) {
        if (now >= a.respawnAt) {
          // Respawn somewhere else in its habitat
          const p = this.randomHabitatPoint(a.kind);
          a.x = p.x;
          a.z = p.z;
          a.y = this.surfaceY(a.kind, p.x, p.z);
          a.hp = a.maxHp;
          a.alive = true;
          a.state = 'idle';
          a.timer = rand(1, 3);
        }
        continue;
      }

      const def = ANIMAL_DEFS[a.kind];
      a.timer -= dt;

      if (a.state === 'idle' || a.state === 'hide') {
        if (a.timer <= 0) {
          this.pickWanderTarget(a);
          a.state = 'walk';
          a.timer = rand(4, 10);
        }
        continue;
      }

      // walk / flee
      const dx = a.targetX - a.x;
      const dz = a.targetZ - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.4 || a.timer <= 0) {
        a.state = 'idle';
        a.timer = rand(def.pauseMin, def.pauseMax);
        continue;
      }

      const speed = def.speed * (a.state === 'flee' ? def.fleeMult : 1);
      // Snakes slither in an S-curve; others walk straight with a small wobble
      const wiggle = a.kind === 'snake' ? Math.sin(now * 0.004 + a.x) * 0.55 : 0;
      const heading = Math.atan2(dx, dz) + wiggle;
      a.rotY = lerpAngle(a.rotY, heading, Math.min(1, dt * (a.state === 'flee' ? 10 : 5)));

      const step = Math.min(dist, speed * dt);
      const nx = a.x + Math.sin(a.rotY) * step;
      const nz = a.z + Math.cos(a.rotY) * step;
      const res = resolveWorldBoundsAndCollisions(nx, nz, def.radius);
      // Stay in habitat; if a step would leave it, stop and re-plan
      if (!this.inHabitat(a.kind, res.x, res.z) && a.state !== 'flee') {
        a.state = 'idle';
        a.timer = rand(0.5, 1.5);
        continue;
      }
      a.x = res.x;
      a.z = res.z;
      a.y = this.surfaceY(a.kind, a.x, a.z);
    }
  }

  /** Gunshots / explosions nearby: turtles pull into their shells, others bolt away. */
  public scareNear(x: number, z: number, radius: number): void {
    for (const a of this.animals.values()) {
      if (!a.alive) continue;
      const dx = a.x - x;
      const dz = a.z - z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      if (a.kind === 'turtle') {
        a.state = 'hide';
        a.timer = rand(3, 5);
      } else {
        const away = Math.atan2(dz, dx) + rand(-0.6, 0.6);
        const run = rand(8, 14);
        a.targetX = a.x + Math.cos(away) * run;
        a.targetZ = a.z + Math.sin(away) * run;
        a.state = 'flee';
        a.timer = rand(2, 3.2);
      }
    }
  }

  public damage(id: string, dmg: number, now: number): { animal: WildAnimal; killed: boolean } | null {
    const a = this.animals.get(id);
    if (!a || !a.alive) return null;
    a.hp = Math.max(0, a.hp - dmg);
    if (a.hp <= 0) {
      a.alive = false;
      a.respawnAt = now + GAME_CONSTANTS.WILDLIFE_RESPAWN_MS;
      return { animal: a, killed: true };
    }
    // Wounded animals flee (turtles hide)
    this.scareNear(a.x, a.z, 0.01);
    return { animal: a, killed: false };
  }

  public getWire(): AnimalWire[] {
    const out: AnimalWire[] = [];
    for (const a of this.animals.values()) {
      if (!a.alive) continue;
      out.push([
        a.id,
        ANIMAL_KIND_ORDER.indexOf(a.kind),
        round2(a.x),
        round2(a.y),
        round2(a.z),
        round2(a.rotY),
        ANIMAL_STATE_ORDER.indexOf(a.state),
        Math.round(a.hp),
        a.maxHp,
      ]);
    }
    return out;
  }
}
