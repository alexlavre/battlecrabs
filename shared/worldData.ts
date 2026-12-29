import { GAME_CONSTANTS } from './constants.js';

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
}

export interface PalmTreeProp {
  x: number;
  y: number;
  z: number;
  height: number;
  lean: number;
  rotation: number;
  fronds: number;
  coconuts: number;
}

export interface RockProp {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotation: number;
  variant: number;
}

export interface StarfishProp {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotation: number;
  colorIndex: number;
}

export interface ShellProp {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotation: number;
  type: 'spiral' | 'scallop';
  colorIndex: number;
}

export interface BeachProp {
  type: 'barrel' | 'crate' | 'driftwood' | 'anchor' | 'chest' | 'bottle' | 'piling' | 'grassTuft';
  x: number;
  y: number;
  z: number;
  rotation: number;
  scale: number;
}

export interface ShipwreckPlacement {
  x: number;
  y: number;
  z: number;
  rotation: number;
}

export interface CigarettePackProp {
  id: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
}

export interface BushProp {
  x: number;
  y: number;
  z: number;
  radius: number;
  rotation: number;
  variant: number;
}

export interface SeaweedProp {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotation: number;
}

/**
 * Volcano island offshore NW of the crab island: visible set dressing and
 * the server-authoritative eruption origin. It is outside the playable
 * bounds (the kraken guards the water anyway) and has no colliders.
 */
export const VOLCANO_ISLAND = {
  x: -108,
  z: -62,
  radius: 36,
  height: 34,
  craterY: 31.5,
  craterRadius: 7.5,
} as const;

export interface WorldLayout {
  shipwreck: ShipwreckPlacement;
  palms: PalmTreeProp[];
  rocks: RockProp[];
  bushes: BushProp[];
  seaweed: SeaweedProp[];
  starfish: StarfishProp[];
  shells: ShellProp[];
  props: BeachProp[];
  cigarettePacks: CigarettePackProp[];
  /** Meme egg: golden toilet tucked SE of the wreck (fixed offset). */
  goldenToilet: ShipwreckPlacement;
  /** Meme egg: Monday coffee crab's home patch NW of the wreck. */
  coffeeHome: { x: number; y: number; z: number };
  colliders: CircleCollider[];
}

export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Larger organic deserted island coastline (~64 radius with coves & peninsulas).
 * Must stay synchronized with ocean shader coastRadius() in client/game/scene.ts!
 */
export function getIslandCoastRadius(angle: number): number {
  return (
    64.0 +
    7.0 * Math.sin(angle * 2 + 0.6) +
    4.6 * Math.cos(angle * 3 - 0.8) +
    2.8 * Math.sin(angle * 5 + 1.4) -
    5.0 * Math.exp(-Math.pow(normalizeAngle(angle - 0.55), 2) * 3.5)
  );
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Deterministic terrain height at world (x, z). Water surface is y = 0.
 */
export function getTerrainHeight(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const coastR = getIslandCoastRadius(angle);
  const norm = dist / coastR;

  if (norm >= 1.75) {
    return -5.2;
  }

  let baseHeight: number;
  if (norm < 1.0) {
    const t = 1 - norm;
    baseHeight = 0.08 + 4.35 * Math.pow(t, 0.72) - 0.65 * Math.pow(t, 2.2);
  } else {
    const over = (norm - 1.0) / 0.75;
    baseHeight = 0.08 - 5.28 * Math.pow(over, 1.35);
  }

  // Rolling coastal dunes & sandy ridges
  const dunes =
    0.42 * Math.sin(x * 0.085 + 0.4) * Math.cos(z * 0.085 - 0.3) +
    0.22 * Math.sin((x + z) * 0.13) +
    0.14 * Math.cos((x - z * 0.8) * 0.19);

  const duneMask = Math.max(0, Math.min(1, 1.15 - norm));

  // Elevated grassy bluff NW of center
  const knollDist = Math.hypot(x + 13, z + 10);
  const knoll = 1.65 * Math.exp(-(knollDist * knollDist) / 290);

  // Secondary rocky dune ridge to the NE
  const ridgeDist = Math.hypot(x - 16, z + 18);
  const ridge = 1.1 * Math.exp(-(ridgeDist * ridgeDist) / 210);

  return baseHeight + dunes * duneMask + knoll + ridge;
}

export function getTerrainNormal(x: number, z: number): { x: number; y: number; z: number } {
  const eps = 0.35;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

let cachedWorldLayout: WorldLayout | null = null;

export function getWorldLayout(): WorldLayout {
  if (cachedWorldLayout) return cachedWorldLayout;

  const rand = createSeededRandom(20261229);
  const colliders: CircleCollider[] = [];

  // 1. Shipwreck beached dramatically in the wider SE bay
  const shipX = 34.5;
  const shipZ = 21.0;
  const shipRot = -0.78;
  const shipwreck: ShipwreckPlacement = {
    x: shipX,
    y: getTerrainHeight(shipX, shipZ) + 0.2,
    z: shipZ,
    rotation: shipRot,
  };

  const shipCos = Math.cos(shipRot);
  const shipSin = Math.sin(shipRot);
  for (const offset of [-5.2, -1.8, 1.6, 4.8]) {
    colliders.push({
      x: shipX + shipCos * offset,
      z: shipZ - shipSin * offset,
      radius: offset === -5.2 || offset === 4.8 ? 2.6 : 3.3,
    });
  }

  // Easter egg: a few cigarette packs scattered in the sand around the
  // wreck (south-west, south, south-east and north of the hull). Fixed
  // offsets so client props and server proximity validation always agree.
  // No colliders: they are small ground litter you walk right up to.
  const cigarettePacks: CigarettePackProp[] = [
    { dx: -7.5, dz: 4.5, rotation: 0.7 },
    { dx: -4.0, dz: 7.5, rotation: 2.4 },
    { dx: 3.0, dz: 7.0, rotation: 1.2 },
    { dx: -3.0, dz: -7.0, rotation: 2.9 },
  ].map((o, i) => {
    const x = shipX + o.dx;
    const z = shipZ + o.dz;
    return { id: `cig_${i}`, x, y: getTerrainHeight(x, z), z, rotation: o.rotation };
  });

  // Meme eggs by the wreck, fixed offsets so client props and server
  // proximity validation always agree. Both spots sit clear of the
  // hull colliders on dry sand (checked: toilet clear by ~1.6u,
  // coffee home by ~1.75u). No colliders of their own: you walk
  // right up to the throne / the tired crab.
  const goldenToilet: ShipwreckPlacement = {
    x: shipX + 8.0,
    y: getTerrainHeight(shipX + 8.0, shipZ + 6.0),
    z: shipZ + 6.0,
    rotation: -2.25, // facing back toward the wreck / beach
  };
  const coffeeHome = {
    x: shipX - 8.0,
    y: getTerrainHeight(shipX - 8.0, shipZ - 3.0),
    z: shipZ - 3.0,
  };

  const isTooCloseToCollider = (x: number, z: number, minGap: number): boolean => {
    for (const c of colliders) {
      if (Math.hypot(x - c.x, z - c.z) < c.radius + minGap) return true;
    }
    return false;
  };

  // 2. 26 Curved Palm Trees across the expanded dunes & bluffs
  const palms: PalmTreeProp[] = [];
  let attempts = 0;
  while (palms.length < 26 && attempts < 550) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const dist = 6 + rand() * 44;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y < 1.55) continue;
    if (isTooCloseToCollider(x, z, 5.2)) continue;

    palms.push({
      x,
      y,
      z,
      height: 7.0 + rand() * 5.2,
      lean: 0.16 + rand() * 0.28,
      rotation: rand() * Math.PI * 2,
      fronds: 7 + Math.floor(rand() * 3),
      coconuts: 2 + Math.floor(rand() * 3),
    });
    colliders.push({ x, z, radius: 0.95 });
  }

  // 3. Dramatic Basalt Sea-Stack & Coastal Boulders
  const rocks: RockProp[] = [];
  const rockSeeds: Array<[number, number, number]> = [
    [-38, -26, 4.6],
    [-33, -31, 3.6],
    [-42, -20, 2.8],
    [-27, -36, 2.9],
    [20, -43, 4.2],
    [25, -39, 2.7],
    [-46, 22, 3.8],
    [-41, 27, 2.5],
    [6, 47, 3.3],
    [13, 44, 2.3],
    [-12, -14, 2.7],
    [17, -18, 2.6],
    [-22, 16, 2.4],
  ];
  for (const [rx, rz, baseScale] of rockSeeds) {
    const ry = getTerrainHeight(rx, rz);
    const sx = baseScale * (0.9 + rand() * 0.35);
    const sy = baseScale * (0.72 + rand() * 0.55);
    const sz = baseScale * (0.9 + rand() * 0.35);
    rocks.push({
      x: rx,
      y: ry - 0.3,
      z: rz,
      scaleX: sx,
      scaleY: sy,
      scaleZ: sz,
      rotation: rand() * Math.PI * 2,
      variant: Math.floor(rand() * 3),
    });
    colliders.push({ x: rx, z: rz, radius: Math.max(sx, sz) * 0.82 });
  }

  attempts = 0;
  while (rocks.length < 34 && attempts < 360) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const coastR = getIslandCoastRadius(angle);
    const dist = coastR * (0.52 + rand() * 0.56);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y < -0.9) continue;
    if (isTooCloseToCollider(x, z, 3.2)) continue;

    const s = 0.95 + rand() * 1.65;
    rocks.push({
      x,
      y: y - 0.15,
      z,
      scaleX: s * (0.9 + rand() * 0.3),
      scaleY: s * (0.58 + rand() * 0.38),
      scaleZ: s * (0.9 + rand() * 0.3),
      rotation: rand() * Math.PI * 2,
      variant: Math.floor(rand() * 3),
    });
    colliders.push({ x, z, radius: s * 0.8 });
  }

  // 4. Beach & Shipwreck props
  const props: BeachProp[] = [];

  const chestX = -16.5;
  const chestZ = 12.5;
  props.push({
    type: 'chest',
    x: chestX,
    y: getTerrainHeight(chestX, chestZ),
    z: chestZ,
    rotation: 0.55,
    scale: 1.3,
  });
  colliders.push({ x: chestX, z: chestZ, radius: 1.35 });

  const anchorX = shipX - 9.0;
  const anchorZ = shipZ + 6.4;
  props.push({
    type: 'anchor',
    x: anchorX,
    y: getTerrainHeight(anchorX, anchorZ),
    z: anchorZ,
    rotation: 1.1,
    scale: 1.35,
  });
  colliders.push({ x: anchorX, z: anchorZ, radius: 1.1 });

  const wreckDebris: Array<{ type: 'barrel' | 'crate'; dx: number; dz: number; rot: number }> = [
    { type: 'barrel', dx: -6.8, dz: -2.2, rot: 0.4 },
    { type: 'barrel', dx: -5.4, dz: -3.6, rot: 1.5 },
    { type: 'crate', dx: -2.5, dz: 6.4, rot: 0.8 },
    { type: 'crate', dx: 2.2, dz: -6.5, rot: 2.1 },
    { type: 'barrel', dx: 7.4, dz: 3.5, rot: 0.2 },
    { type: 'crate', dx: -22.0, dz: 31.0, rot: 1.2 },
    { type: 'barrel', dx: -20.2, dz: 32.4, rot: 0.5 },
    { type: 'barrel', dx: -42.0, dz: -28.0, rot: 0.9 },
  ];
  for (const d of wreckDebris) {
    const px = shipX + d.dx;
    const pz = shipZ + d.dz;
    if (!isTooCloseToCollider(px, pz, 1.1)) {
      props.push({
        type: d.type,
        x: px,
        y: getTerrainHeight(px, pz),
        z: pz,
        rotation: d.rot,
        scale: 1.0 + rand() * 0.22,
      });
      colliders.push({ x: px, z: pz, radius: 0.95 });
    }
  }

  // Weathered pier pilings jutting out of the western shallow surf
  const pilingPositions: Array<[number, number, number]> = [
    [-62.5, 5.5, 1.2],
    [-66.0, 6.8, 1.0],
    [-63.5, 10.2, 1.1],
    [-67.5, 11.1, 0.9],
  ];
  for (const [px, pz, sc] of pilingPositions) {
    props.push({
      type: 'piling',
      x: px,
      y: getTerrainHeight(px, pz),
      z: pz,
      rotation: rand() * Math.PI * 2,
      scale: sc,
    });
    colliders.push({ x: px, z: pz, radius: 0.65 });
  }

  for (let i = 0; i < 14; i++) {
    const angle = rand() * Math.PI * 2;
    const coastR = getIslandCoastRadius(angle);
    const dist = coastR * (0.76 + rand() * 0.17);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y > 0.25 && !isTooCloseToCollider(x, z, 2.0)) {
      props.push({
        type: 'driftwood',
        x,
        y,
        z,
        rotation: angle + Math.PI * 0.5 + (rand() - 0.5) * 0.5,
        scale: 1.0 + rand() * 0.65,
      });
    }
  }

  for (let i = 0; i < 10; i++) {
    const angle = rand() * Math.PI * 2;
    const coastR = getIslandCoastRadius(angle);
    const dist = coastR * (0.84 + rand() * 0.14);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y > 0.05 && !isTooCloseToCollider(x, z, 1.0)) {
      props.push({
        type: 'bottle',
        x,
        y,
        z,
        rotation: rand() * Math.PI * 2,
        scale: 0.9 + rand() * 0.3,
      });
    }
  }

  for (let i = 0; i < 64; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = rand() * 38;
    const x = Math.cos(angle) * dist - 5;
    const z = Math.sin(angle) * dist - 4;
    const y = getTerrainHeight(x, z);
    if (y > 2.65 && !isTooCloseToCollider(x, z, 0.9)) {
      props.push({
        type: 'grassTuft',
        x,
        y,
        z,
        rotation: rand() * Math.PI * 2,
        scale: 0.85 + rand() * 0.8,
      });
    }
  }

  // 5. Lush Tropical Cover Bushes & Sea-Ferns (passable foliage crabs can hide & take cover in!)
  const bushes: BushProp[] = [];
  let bushAttempts = 0;
  while (bushes.length < 28 && bushAttempts < 420) {
    bushAttempts++;
    const angle = rand() * Math.PI * 2;
    const coastR = getIslandCoastRadius(angle);
    const dist = coastR * (0.14 + rand() * 0.68);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y < 0.85) continue;
    if (isTooCloseToCollider(x, z, 1.35)) continue;
    let tooCloseBush = false;
    for (const b of bushes) {
      if (Math.hypot(x - b.x, z - b.z) < 5.5) {
        tooCloseBush = true;
        break;
      }
    }
    if (tooCloseBush) continue;

    bushes.push({
      x,
      y,
      z,
      radius: 1.55 + rand() * 0.75,
      rotation: rand() * Math.PI * 2,
      variant: Math.floor(rand() * 3),
    });
  }

  // 5b. Washed-up Coastal Seaweed clumps (crabs graze near seaweed & starfish to restore stamina fast!)
  const seaweed: SeaweedProp[] = [];
  for (let i = 0; i < 48; i++) {
    const angle = rand() * Math.PI * 2;
    const coastR = getIslandCoastRadius(angle);
    const dist = coastR * (0.68 + rand() * 0.34);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y < -0.25 || y > 1.8) continue;
    if (isTooCloseToCollider(x, z, 0.9)) continue;
    seaweed.push({
      x,
      y,
      z,
      scale: 0.75 + rand() * 0.65,
      rotation: rand() * Math.PI * 2,
    });
  }

  // 6. Starfish
  const starfish: StarfishProp[] = [];
  for (let i = 0; i < 90; i++) {
    const angle = rand() * Math.PI * 2;
    const coastR = getIslandCoastRadius(angle);
    const dist = coastR * (0.45 + rand() * 0.57);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y < -0.2 || y > 3.1) continue;
    if (isTooCloseToCollider(x, z, 0.8)) continue;
    starfish.push({
      x,
      y,
      z,
      scale: 0.45 + rand() * 0.55,
      rotation: rand() * Math.PI * 2,
      colorIndex: Math.floor(rand() * 4),
    });
  }

  // 6. Seashells
  const shells: ShellProp[] = [];
  for (let i = 0; i < 105; i++) {
    const angle = rand() * Math.PI * 2;
    const coastR = getIslandCoastRadius(angle);
    const dist = coastR * (0.5 + rand() * 0.53);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y < -0.15 || y > 2.8) continue;
    if (isTooCloseToCollider(x, z, 0.6)) continue;
    shells.push({
      x,
      y,
      z,
      scale: 0.35 + rand() * 0.45,
      rotation: rand() * Math.PI * 2,
      type: rand() > 0.45 ? 'scallop' : 'spiral',
      colorIndex: Math.floor(rand() * 4),
    });
  }

  cachedWorldLayout = {
    shipwreck,
    palms,
    rocks,
    bushes,
    seaweed,
    starfish,
    shells,
    props,
    cigarettePacks,
    goldenToilet,
    coffeeHome,
    colliders,
  };
  return cachedWorldLayout;
}

/**
 * Checks if a crab is near edible beach food (seaweed or starfish) for fast stamina regeneration!
 */
export function getNearbyFoodAt(x: number, z: number): 'seaweed' | 'starfish' | null {
  const layout = getWorldLayout();
  for (const sw of layout.seaweed) {
    if (Math.hypot(x - sw.x, z - sw.z) <= 2.9) {
      return 'seaweed';
    }
  }
  for (const sf of layout.starfish) {
    if (Math.hypot(x - sf.x, z - sf.z) <= 2.7) {
      return 'starfish';
    }
  }
  return null;
}

/**
 * Checks whether a crab at (x, z) is taking cover behind/inside a coastal plant or beside a rock/shipwreck.
 */
export function getCoverTypeAt(x: number, z: number): 'none' | 'plant' | 'rock' {
  const layout = getWorldLayout();
  for (const b of layout.bushes) {
    if (Math.hypot(x - b.x, z - b.z) <= b.radius + 0.55) {
      return 'plant';
    }
  }
  for (const c of layout.colliders) {
    if (Math.hypot(x - c.x, z - c.z) <= c.radius + 1.55) {
      return 'rock';
    }
  }
  return 'none';
}

export function resolveWorldBoundsAndCollisions(
  x: number,
  z: number,
  entityRadius: number
): { x: number; z: number } {
  let nx = x;
  let nz = z;

  const layout = getWorldLayout();
  for (const c of layout.colliders) {
    const dx = nx - c.x;
    const dz = nz - c.z;
    const minDist = c.radius + entityRadius;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq) || 0.001;
      const push = minDist - dist;
      nx += (dx / dist) * push;
      nz += (dz / dist) * push;
    }
  }

  const h = getTerrainHeight(nx, nz);
  if (h < GAME_CONSTANTS.MAX_WADE_DEPTH) {
    const angle = Math.atan2(nz, nx);
    const coastR = getIslandCoastRadius(angle);
    const maxR = coastR * 1.14;
    const currentDist = Math.hypot(nx, nz) || 1;
    if (currentDist > maxR) {
      nx = (nx / currentDist) * maxR;
      nz = (nz / currentDist) * maxR;
    }
  }

  return { x: nx, z: nz };
}

export function findSafeBeachSpawn(rand: () => number = Math.random): { x: number; y: number; z: number } {
  const layout = getWorldLayout();
  for (let i = 0; i < 90; i++) {
    const angle = rand() * Math.PI * 2;
    const coastR = getIslandCoastRadius(angle);
    const dist = coastR * (0.18 + rand() * 0.74);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = getTerrainHeight(x, z);
    if (y < 0.35) continue;

    let blocked = false;
    for (const c of layout.colliders) {
      if (Math.hypot(x - c.x, z - c.z) < c.radius + 1.6) {
        blocked = true;
        break;
      }
    }
    if (!blocked) return { x, y, z };
  }
  return { x: 0, y: getTerrainHeight(0, 0), z: 0 };
}
