import * as THREE from 'three';
import { getTerrainHeight } from '../../shared/worldData';
import { addToonOutline, createToonMaterial } from './toonMaterials';

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  spin: number;
  leaveSplatter?: boolean;
}

interface Tracer {
  line: THREE.Mesh;
  life: number;
  maxLife: number;
  pooled?: boolean; // pooled tracers return to the pool instead of disposing
}

interface GroundDecal {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  baseOpacity?: number;
}

interface RagdollBody {
  mesh: THREE.Object3D;
  limbs: THREE.Object3D[];
  vx: number;
  vy: number;
  vz: number;
  angX: number;
  angY: number;
  angZ: number;
  radius: number;
  bounces: number;
  life: number;
  maxLife: number;
  isMainCorpse: boolean;
}

interface MuzzleFlash {
  light: THREE.PointLight;
  life: number;
  maxLife: number;
  peak: number;
}

const puffGeo = new THREE.DodecahedronGeometry(0.24, 0);
const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
const dropGeo = new THREE.SphereGeometry(0.14, 6, 5);
const shardGeo = new THREE.TetrahedronGeometry(0.24, 0);
const moundGeo = new THREE.ConeGeometry(0.75, 0.36, 9);
moundGeo.translate(0, 0.14, 0);
const splatterGeo = new THREE.CircleGeometry(0.45, 10);
splatterGeo.rotateX(-Math.PI / 2);

// Ragdoll shared crab piece geometries
const ragBodyGeo = new THREE.SphereGeometry(0.68, 12, 8);
ragBodyGeo.scale(1.18, 0.62, 0.94);
const ragLegGeo = new THREE.CylinderGeometry(0.045, 0.075, 0.64, 6);
ragLegGeo.translate(0, -0.32, 0);
const ragClawGeo = new THREE.SphereGeometry(0.24, 8, 7);
ragClawGeo.scale(1.1, 0.85, 1.35);
const ragEyeGeo = new THREE.SphereGeometry(0.14, 8, 6);

const sandMat = createToonMaterial(0xf5d287);
const smokeMat = new THREE.MeshBasicMaterial({ color: 0xf4f1e6 });
const darkSmokeMat = new THREE.MeshBasicMaterial({ color: 0x8e8980 });
const flashMat = new THREE.MeshBasicMaterial({ color: 0xffe46b });
const sparkMat = new THREE.MeshBasicMaterial({ color: 0xff922e });
const splashMat = new THREE.MeshBasicMaterial({ color: 0xdffcff });
// Kraken tell: translucent bubbles rising and popping at the surface.
const bubbleMat = new THREE.MeshBasicMaterial({
  color: 0xbdf3ff,
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
});
// Easter-egg cigarette smoke: soft translucent puffs that grow as they rise.
const cigSmokeMat = new THREE.MeshBasicMaterial({
  color: 0xe8ece6,
  transparent: true,
  opacity: 0.38,
  depthWrite: false,
});

// Violent stylized crimson & shell materials
const goreBrightMat = createToonMaterial(0xd91c26);
const goreDarkMat = createToonMaterial(0x8c0f18);
const shellShardMat = createToonMaterial(0xf24a38);
const ragLegMat = createToonMaterial(0xc82f22);
const ragEyeMat = createToonMaterial(0xffffff);
const ragPupilMat = new THREE.MeshBasicMaterial({ color: 0x160c0c });
const splatterMat = new THREE.MeshBasicMaterial({
  color: 0x9e131c,
  transparent: true,
  opacity: 0.78,
  depthWrite: false,
});

const slashMat = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0.92,
  side: THREE.DoubleSide,
});
const tracerMat = new THREE.MeshBasicMaterial({
  color: 0xffef94,
  transparent: true,
  opacity: 0.95,
});

const rippleGeo = new THREE.RingGeometry(0.42, 0.52, 24);
rippleGeo.rotateX(-Math.PI / 2);
const rippleMat = new THREE.MeshBasicMaterial({
  color: 0xeafcff,
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
  side: THREE.DoubleSide,
});
const featherGeo = new THREE.PlaneGeometry(0.32, 0.12);
const featherWhiteMat = new THREE.MeshBasicMaterial({
  color: 0xf4f0e8,
  side: THREE.DoubleSide,
});
const featherGrayMat = new THREE.MeshBasicMaterial({
  color: 0x5c636d,
  side: THREE.DoubleSide,
});
// Parrot palettes (body/wing/tail/crest) for death feather bursts.
const parrotFeatherMats = [0x2fae4e, 0xe33b3b, 0x2456c8, 0xf2c230, 0x8a4fc9, 0xe56aa7].map(
  (color) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
);

const MAX_PARTICLES = 420;
const MAX_DECALS = 90;

// Soft radial sprite texture for smoke-bomb clouds.
let smokeSpriteTex: THREE.Texture | null = null;
function getSmokeSpriteTexture(): THREE.Texture {
  if (smokeSpriteTex) return smokeSpriteTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(235,232,225,0.85)');
  grad.addColorStop(0.55, 'rgba(210,206,198,0.45)');
  grad.addColorStop(1, 'rgba(200,196,188,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  smokeSpriteTex = new THREE.CanvasTexture(canvas);
  return smokeSpriteTex;
}

interface CloudSprite {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  baseScale: number;
  driftX: number;
  driftZ: number;
  baseOpacity: number;
  rise?: number; // upward drift u/s (explosion smoke column)
}

const confettiMats = [0xff5a5a, 0xffc93c, 0x4ce08a, 0x4aa8ff, 0xc77dff, 0xff8fab].map(
  (c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })
);
const confettiGeo = new THREE.PlaneGeometry(0.16, 0.26);
const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xffd94a });
const emberMat = new THREE.MeshBasicMaterial({ color: 0xff4a1e, transparent: true, opacity: 0.95 });
const coconutChunkMat = createToonMaterial(0x6b4423);

export class ParticleSystem {
  private readonly group = new THREE.Group();
  // Mobile quality tier halves the particle/decal caps.
  private maxParticles = MAX_PARTICLES;
  private maxDecals = MAX_DECALS;

  public setCapScale(scale: number): void {
    this.maxParticles = Math.max(60, Math.round(MAX_PARTICLES * scale));
    this.maxDecals = Math.max(20, Math.round(MAX_DECALS * scale));
  }
  private particles: Particle[] = [];
  // Reused particle meshes (geometry/material swapped on checkout) so a
  // firefight does not allocate a Mesh per droplet.
  private meshPool: THREE.Mesh[] = [];

  private obtainMesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh | null {
    if (this.particles.length >= this.maxParticles) return null;
    const mesh = this.meshPool.pop() ?? new THREE.Mesh(geo, mat);
    mesh.geometry = geo;
    mesh.material = mat;
    mesh.rotation.set(0, 0, 0);
    mesh.scale.setScalar(1);
    this.group.add(mesh);
    return mesh;
  }

  private releaseMesh(mesh: THREE.Mesh): void {
    this.group.remove(mesh);
    if (this.meshPool.length < this.maxParticles) this.meshPool.push(mesh);
  }
  private cloudSprites: CloudSprite[] = [];
  private shockwaves: Array<{ mesh: THREE.Mesh; life: number; maxLife: number; maxScale: number }> = [];
  private tracers: Tracer[] = [];
  // Pooled tracer beams: unit cylinder scaled to shot length, each pool
  // mesh owns one material (for opacity fade). Zero allocation per shot.
  private tracerPool: THREE.Mesh[] = [];
  private static readonly tracerGeo = (() => {
    const g = new THREE.CylinderGeometry(0.05, 0.024, 1, 5);
    g.rotateX(Math.PI / 2);
    return g;
  })();

  private spawnTracer(
    fx: number, fy: number, fz: number, tx: number, ty: number, tz: number,
    color: number, maxLife: number, width = 1
  ): void {
    const dx = tx - fx, dy = ty - fy, dz = tz - fz;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.2) return;
    let beam = this.tracerPool.pop();
    if (!beam) {
      if (this.tracers.length >= 40) return; // cap: drop extras in a firefight
      beam = new THREE.Mesh(ParticleSystem.tracerGeo, tracerMat.clone());
    }
    (beam.material as THREE.MeshBasicMaterial).color.setHex(color);
    (beam.material as THREE.MeshBasicMaterial).opacity = 0.95;
    beam.position.set(fx + dx / 2, fy + dy / 2, fz + dz / 2);
    beam.scale.set(width, width, dist);
    beam.lookAt(tx, ty, tz);
    this.group.add(beam);
    this.tracers.push({ line: beam, life: 0, maxLife, pooled: true });
  }
  private decals: GroundDecal[] = [];
  private ragdolls: RagdollBody[] = [];
  private flashes: MuzzleFlash[] = [];
  private ripples: GroundDecal[] = [];

  // Muzzle/explosion flash lights are pooled and PERMANENTLY in the
  // scene (intensity 0 when idle). Adding/removing a PointLight changes
  // the scene's light count, which forces Three.js to recompile every
  // lit material — that was the visible first-shot hitch. Reusing a
  // fixed pool keeps NUM_POINT_LIGHTS constant forever.
  private readonly flashPool: THREE.PointLight[] = [];

  constructor(scene: THREE.Scene, capScale = 1) {
    this.setCapScale(capScale);
    scene.add(this.group);
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffbe42, 0, 11);
      light.position.set(0, -50, 0);
      this.group.add(light);
      this.flashPool.push(light);
    }
  }

  private spawnFlash(
    color: number, peak: number, distance: number,
    x: number, y: number, z: number, maxLife: number
  ): void {
    // Reuse an idle pooled light; if all are flashing, steal the oldest.
    let light = this.flashPool.find((l) => !this.flashes.some((f) => f.light === l));
    if (!light) {
      const oldest = this.flashes.shift();
      if (!oldest) return;
      light = oldest.light;
    }
    light.color.setHex(color);
    light.distance = distance;
    light.intensity = peak;
    light.position.set(x, y, z);
    this.flashes.push({ light, life: 0, maxLife, peak });
  }

  /** Crab Rave colored light pulse (pooled flash light, no new lights). */
  public spawnRaveFlash(x: number, y: number, z: number, color: number): void {
    this.spawnFlash(color, 55, 34, x, y + 3.2, z, 0.42);
  }

  public spawnSandPuff(x: number, y: number, z: number, count = 4, power = 1): void {
    for (let i = 0; i < count; i++) {
      const mesh = this.obtainMesh(puffGeo, sandMat);
      if (!mesh) return;
      const a = Math.random() * Math.PI * 2;
      const spd = (1.2 + Math.random() * 2.4) * power;
      mesh.position.set(x + Math.cos(a) * 0.25, y + 0.15, z + Math.sin(a) * 0.25);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: (2.2 + Math.random() * 2.5) * power,
        vz: Math.sin(a) * spd,
        gravity: 11,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.25,
        startScale: 0.65 * power,
        endScale: 0.05,
        spin: 6,
      });
    }
  }

  /** Cigarette smoke puffs: slow rise (negative gravity), growing scale. */
  public spawnSmokePuff(x: number, y: number, z: number, count = 2): void {
    for (let i = 0; i < count; i++) {
      const mesh = this.obtainMesh(puffGeo, cigSmokeMat);
      if (!mesh) return;
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.16,
        y + Math.random() * 0.12,
        z + (Math.random() - 0.5) * 0.16
      );
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 0.35,
        vy: 0.75 + Math.random() * 0.5,
        vz: (Math.random() - 0.5) * 0.35,
        gravity: -0.55, // buoyant: smoke accelerates gently upward
        life: 0,
        maxLife: 1.3 + Math.random() * 0.9,
        startScale: 0.32,
        endScale: 1.7,
        spin: 1.2,
      });
    }
  }

  /** Bubbles churning around a crab the kraken has noticed (intensity 0..1). */
  public spawnKrakenBubbles(x: number, z: number, intensity: number): void {
    const count = Math.round(4 + intensity * 14);
    const radius = 0.7 + intensity * 1.1;
    for (let i = 0; i < count; i++) {
      const mesh = this.obtainMesh(dropGeo, bubbleMat);
      if (!mesh) return;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      mesh.position.set(x + Math.cos(a) * r, -0.25 + Math.random() * 0.2, z + Math.sin(a) * r);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 0.4,
        vy: 0.9 + Math.random() * 0.9 + intensity * 0.8,
        vz: (Math.random() - 0.5) * 0.4,
        gravity: -1.6, // buoyant: bubbles accelerate upward, then pop
        life: 0,
        maxLife: 0.55 + Math.random() * 0.4,
        startScale: 0.5 + Math.random() * 0.7,
        endScale: 1.5 + intensity,
        spin: 2,
      });
    }
  }

  public spawnWaterSplash(x: number, y: number, z: number, count = 4): void {
    for (let i = 0; i < count; i++) {
      const mesh = this.obtainMesh(puffGeo, splashMat);
      if (!mesh) return;
      const a = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.0;
      mesh.position.set(x, y + 0.1, z);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 2.5 + Math.random() * 2.2,
        vz: Math.sin(a) * spd,
        gravity: 13,
        life: 0,
        maxLife: 0.45,
        startScale: 0.55,
        endScale: 0.05,
        spin: 4,
      });
    }
  }

  public spawnPistolShot(
    fx: number,
    fy: number,
    fz: number,
    tx: number,
    ty: number,
    tz: number
  ): void {
    const start = new THREE.Vector3(fx, fy, fz);
    const end = new THREE.Vector3(tx, ty, tz);
    const dir = end.clone().sub(start).normalize();

    // Dynamic golden flintlock muzzle flash light (pooled, see above)!
    this.spawnFlash(0xffbe42, 7.5, 11, fx, fy + 0.2, fz, 0.095);

    // Punchy black-powder smoke plume + sparks spraying forward from barrel
    for (let i = 0; i < 11; i++) {
      const isFlash = i < 2;
      const isSpark = i >= 2 && i < 6;
      const mesh = this.obtainMesh(
        isSpark ? sparkGeo : puffGeo,
        isFlash ? flashMat : isSpark ? sparkMat : i % 2 === 0 ? smokeMat : darkSmokeMat
      );
      if (!mesh) continue;
      const spread = isSpark ? 3.4 : 1.6;
      const fwdPush = isSpark ? 5.5 + Math.random() * 4 : 1.8 + Math.random() * 2.2;
      mesh.position.set(fx, fy, fz);
      this.particles.push({
        mesh,
        vx: dir.x * fwdPush + (Math.random() - 0.5) * spread,
        vy: dir.y * fwdPush + (isSpark ? 1.5 : 1.1) + Math.random() * 1.4,
        vz: dir.z * fwdPush + (Math.random() - 0.5) * spread,
        gravity: isSpark ? 14 : -0.7,
        life: 0,
        maxLife: isFlash ? 0.11 : isSpark ? 0.26 : 0.72,
        startScale: isFlash ? 1.35 : isSpark ? 0.9 : 0.65,
        endScale: isFlash ? 0.1 : isSpark ? 0.05 : 2.1,
        spin: isSpark ? 14 : 3,
      });
    }

    // Crisp hot musket tracer streak (pooled, golden)
    this.spawnTracer(fx, fy, fz, tx, ty, tz, 0xffef94, 0.14, 1.1);
  }

  public spawnKnifeSlash(x: number, y: number, z: number, rotY: number): void {
    const arcGeo = new THREE.RingGeometry(0.75, 1.95, 10, 1, -Math.PI * 0.4, Math.PI * 0.8);
    arcGeo.rotateX(-Math.PI / 2);
    const arc = new THREE.Mesh(arcGeo, slashMat.clone());
    arc.position.set(x, y + 0.65, z);
    arc.rotation.y = rotY;
    this.group.add(arc);
    this.tracers.push({ line: arc, life: 0, maxLife: 0.2 });
  }

  /**
   * Violent crab death: launches an articulated tumbling ragdoll corpse + severed limbs,
   * shell shards, and crimson splatter bursts along the kill impact vector!
   */
  /**
   * Massive multi-pellet pirate blunderbuss shotgun blast!
   */
  public spawnShotgunBlast(
    fx: number,
    fy: number,
    fz: number,
    pellets: Array<{ toX: number; toY: number; toZ: number }>
  ): void {
    const start = new THREE.Vector3(fx, fy, fz);

    // Big bright muzzle flash illumination (pooled)
    this.spawnFlash(0xff9b35, 11.5, 16, fx, fy + 0.25, fz, 0.13);

    // Heavy wide plume of smoke & fiery sparks
    const mainEnd = pellets[0]
      ? new THREE.Vector3(pellets[0].toX, pellets[0].toY, pellets[0].toZ)
      : start.clone().add(new THREE.Vector3(0, 0, 1));
    const dir = mainEnd.clone().sub(start).normalize();

    for (let i = 0; i < 18; i++) {
      const isFlash = i < 4;
      const isSpark = i >= 4 && i < 10;
      const mesh = this.obtainMesh(
        isSpark ? sparkGeo : puffGeo,
        isFlash ? flashMat : isSpark ? sparkMat : i % 2 === 0 ? smokeMat : darkSmokeMat
      );
      if (!mesh) continue;
      const spread = isSpark ? 5.2 : 2.8;
      const fwdPush = isSpark ? 7.5 + Math.random() * 5 : 2.2 + Math.random() * 3.0;
      mesh.position.set(fx, fy, fz);
      this.particles.push({
        mesh,
        vx: dir.x * fwdPush + (Math.random() - 0.5) * spread,
        vy: dir.y * fwdPush + (isSpark ? 1.8 : 1.3) + Math.random() * 1.6,
        vz: dir.z * fwdPush + (Math.random() - 0.5) * spread,
        gravity: isSpark ? 14 : -0.6,
        life: 0,
        maxLife: isFlash ? 0.14 : isSpark ? 0.3 : 0.85,
        startScale: isFlash ? 1.65 : isSpark ? 1.05 : 0.85,
        endScale: isFlash ? 0.1 : isSpark ? 0.05 : 2.6,
        spin: isSpark ? 16 : 3,
      });
    }

    // All 7 pellet streaks fanning outward (pooled, orange, thinner)
    for (const p of pellets) {
      this.spawnTracer(fx, fy, fz, p.toX, p.toY, p.toZ, 0xffb35c, 0.16, 0.9);
    }
  }

  /**
   * Golden treasure burst when opening an ammo box or grabbing the special Shotgun!
   */
  public spawnGoldenBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 16; i++) {
      const mesh = this.obtainMesh(sparkGeo, i % 2 === 0 ? flashMat : sparkMat);
      if (!mesh) continue;
      const a = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 4.5;
      mesh.position.set(x, y + 0.5, z);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 3.5 + Math.random() * 4.2,
        vz: Math.sin(a) * spd,
        gravity: 11,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.25,
        startScale: 1.4,
        endScale: 0.05,
        spin: 12,
      });
    }
  }

  /**
   * Non-lethal bullet or knife hit sparks (blood droplets + shell chips!).
   */
  public spawnHitSparks(
    x: number,
    y: number,
    z: number,
    weapon: 'pistol' | 'shotgun' | 'knife' | 'seagull' | 'coconut' | 'kraken' | 'volcano' | 'sniper' | 'm16' | 'silenced' | 'sniper' | 'm16' | 'silenced',
    dirX = 0,
    dirY = 0.3,
    dirZ = 0,
    zone?: 'head' | 'body' | 'limb'
  ): void {
    // Violent directional burst: most blood/chunks spray AWAY from the
    // shooter along the shot direction in a cone, the rest erupts radially.
    const headshot = zone === 'head';
    const count =
      weapon === 'shotgun' ? 36 : weapon === 'pistol' ? (headshot ? 34 : 26) : weapon === 'seagull' ? 24 : 18;
    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    const nx = dirX / len, ny = dirY / len, nz = dirZ / len;
    const originY = y + (headshot ? 0.95 : 0.55);
    for (let i = 0; i < count; i++) {
      const isShard = i % 4 === 0;
      const isMist = i % 7 === 3;
      const mesh = this.obtainMesh(
        isShard ? shardGeo : isMist ? puffGeo : dropGeo,
        isShard ? shellShardMat : isMist ? goreDarkMat : i % 2 === 0 ? goreBrightMat : goreDarkMat
      );
      if (!mesh) break;
      mesh.position.set(x, originY, z);
      const directional = i % 10 < 7; // 70% cone spray, 30% radial eruption
      const a = Math.random() * Math.PI * 2;
      const radialSpd = 2.2 + Math.random() * 4.6;
      const coneSpd = 6.5 + Math.random() * (headshot ? 10.5 : 8.5);
      const spread = 2.6 + Math.random() * 2.4;
      this.particles.push({
        mesh,
        vx: directional ? nx * coneSpd + (Math.random() - 0.5) * spread : Math.cos(a) * radialSpd,
        vy: directional
          ? Math.abs(ny) * coneSpd * 0.5 + 2.6 + Math.random() * 5.2
          : 3.0 + Math.random() * 5.4,
        vz: directional ? nz * coneSpd + (Math.random() - 0.5) * spread : Math.sin(a) * radialSpd,
        gravity: isMist ? 6 : 20,
        life: 0,
        maxLife: isMist ? 0.55 + Math.random() * 0.3 : 0.5 + Math.random() * 0.4,
        startScale: isShard ? 1.05 : isMist ? 1.5 : 1.25,
        endScale: isMist ? 2.6 : 0.08,
        spin: 15,
        leaveSplatter: !isShard && !isMist && i % 3 === 0,
      });
    }
    // Immediate splatter under the victim so every solid hit marks the sand.
    this.spawnSplatterDecal(x, z, headshot ? 1.15 : 0.8);
  }

  /** Single blood drip from a low-HP crab (see BLEED_HP_THRESHOLD). */
  public spawnBloodDrip(x: number, y: number, z: number): void {
    const mesh = this.obtainMesh(dropGeo, goreDarkMat);
    if (!mesh) return;
    mesh.position.set(x + (Math.random() - 0.5) * 0.5, y + 0.42, z + (Math.random() - 0.5) * 0.5);
    this.particles.push({
      mesh,
      vx: (Math.random() - 0.5) * 0.5,
      vy: -0.4,
      vz: (Math.random() - 0.5) * 0.5,
      gravity: 15,
      life: 0,
      maxLife: 0.5,
      startScale: 0.85,
      endScale: 0.5,
      spin: 2,
      leaveSplatter: true,
    });
  }

  /** Fading blood pool left by a bleeding crab; gone after ~8s. */
  public spawnBloodPool(x: number, z: number): void {
    this.spawnSplatterDecal(x, z, 0.55 + Math.random() * 0.5, 8);
  }

  /** Expanding ripple ring where a crab wades through shallow water. */
  public spawnWaterRipple(x: number, z: number): void {
    if (this.ripples.length >= 40) return;
    const mesh = new THREE.Mesh(rippleGeo, rippleMat.clone());
    mesh.position.set(x, 0.045, z);
    mesh.scale.setScalar(0.5);
    this.group.add(mesh);
    this.ripples.push({ mesh, life: 0, maxLife: 0.9 });
  }

  /**
   * Dramatic feather explosion when a predator seagull swoop-strikes the beach!
   */
  public spawnFeatherBurst(x: number, y: number, z: number): void {
    this.spawnSandPuff(x, y, z, 7, 1.25);
    for (let i = 0; i < 16; i++) {
      const mesh = this.obtainMesh(featherGeo, i % 3 === 0 ? featherGrayMat : featherWhiteMat);
      if (!mesh) continue;
      mesh.position.set(x + (Math.random() - 0.5) * 0.6, y + 0.8, z + (Math.random() - 0.5) * 0.6);
      this.group.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 4.2;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 2.6 + Math.random() * 3.8,
        vz: Math.sin(a) * spd,
        gravity: 2.8, // feathers flutter gently downward!
        life: 0,
        maxLife: 1.5 + Math.random() * 0.8,
        startScale: 1.0,
        endScale: 0.4,
        spin: 7,
      });
    }
  }

  /** Animal death: big feather burst (colorful for parrots). */
  public spawnAnimalFeatherBurst(
    x: number, y: number, z: number, kind: 'parrot' | 'seagull', colorIdx = 0
  ): void {
    const count = kind === 'parrot' ? 30 : 26;
    for (let i = 0; i < count; i++) {
      const mat =
        kind === 'parrot'
          ? parrotFeatherMats[(colorIdx + i) % parrotFeatherMats.length]
          : i % 3 === 0 ? featherGrayMat : featherWhiteMat;
      const mesh = this.obtainMesh(featherGeo, mat);
      if (!mesh) continue;
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, y + (Math.random() - 0.5) * 0.5, z + (Math.random() - 0.5) * 0.5);
      mesh.scale.setScalar(1.15);
      this.group.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const spd = 1.8 + Math.random() * 4.6;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 2.2 + Math.random() * 4.2,
        vz: Math.sin(a) * spd,
        gravity: 2.8, // feathers flutter gently downward
        life: 0,
        maxLife: 1.6 + Math.random() * 0.9,
        startScale: 1.15,
        endScale: 0.4,
        spin: 8,
      });
    }
  }

  public spawnCrabRagdoll(
    x: number,
    y: number,
    z: number,
    scale: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    weapon: 'pistol' | 'shotgun' | 'knife' | 'seagull' | 'coconut' | 'kraken' | 'volcano' | 'sniper' | 'm16' | 'silenced' | 'sniper' | 'm16' | 'silenced',
    isPlayer: boolean
  ): void {
    // Cap active corpses so frame rate never dips
    while (this.ragdolls.length > 42) {
      const old = this.ragdolls.shift();
      if (old) this.group.remove(old.mesh);
    }

    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    const nx = dirX / len;
    const ny = dirY / len;
    const nz = dirZ / len;
    const blastPower =
      weapon === 'coconut'
        ? 24.0
        : weapon === 'shotgun'
        ? 21.0
        : weapon === 'pistol'
        ? isPlayer
          ? 15.5
          : 13.0
        : 10.5;

    // 1. Main Tumbling Ragdoll Crab Corpse (with floppy dangling limbs & dead X-eyes!)
    const corpse = new THREE.Group();
    corpse.position.set(x, y + 0.55 * scale, z);
    corpse.scale.setScalar(scale);

    const shell = new THREE.Mesh(ragBodyGeo, shellShardMat);
    shell.castShadow = true;
    addToonOutline(shell, 1.07);
    corpse.add(shell);

    // Dead crossed eyes popping out
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(ragEyeGeo, ragEyeMat);
      eye.position.set(side * 0.32, 0.48, 0.42);
      const x1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.03), ragPupilMat);
      x1.position.set(0, 0, 0.13);
      x1.rotation.z = Math.PI / 4;
      const x2 = x1.clone();
      x2.rotation.z = -Math.PI / 4;
      eye.add(x1, x2);
      corpse.add(eye);
    }

    // Floppy remaining legs attached to ragdoll (flail wildly during flight!)
    const floppyLimbs: THREE.Object3D[] = [];
    for (const side of [-1, 1]) {
      for (const lz of [0.18, -0.2]) {
        const leg = new THREE.Mesh(ragLegGeo, ragLegMat);
        leg.position.set(side * 0.65, -0.04, lz);
        leg.rotation.z = side * 0.65;
        corpse.add(leg);
        floppyLimbs.push(leg);
      }
    }
    // One remaining dangling claw
    const leftClaw = new THREE.Mesh(ragClawGeo, shellShardMat);
    leftClaw.position.set(-0.68, 0.08, 0.55);
    corpse.add(leftClaw);
    floppyLimbs.push(leftClaw);

    this.group.add(corpse);
    this.ragdolls.push({
      mesh: corpse,
      limbs: floppyLimbs,
      vx: nx * blastPower + (Math.random() - 0.5) * 3.5,
      vy: Math.max(6.2, ny * blastPower + 6.8 + Math.random() * 2.5),
      vz: nz * blastPower + (Math.random() - 0.5) * 3.5,
      angX: (Math.random() > 0.5 ? 1 : -1) * (9 + Math.random() * 8),
      angY: (Math.random() - 0.5) * 14,
      angZ: (Math.random() > 0.5 ? 1 : -1) * (8 + Math.random() * 7),
      radius: 0.45 * scale,
      bounces: 0,
      life: 0,
      maxLife: 6.5,
      isMainCorpse: true,
    });

    // 2. Severed Flying Crab Parts (claw, 2 legs, shell chunk) tumbling independently!
    const partSpecs: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material; sc: number }> = [
      { geo: ragClawGeo, mat: shellShardMat, sc: 1.05 * scale },
      { geo: ragLegGeo, mat: ragLegMat, sc: 1.15 * scale },
      { geo: ragLegGeo, mat: ragLegMat, sc: 1.05 * scale },
      { geo: shardGeo, mat: shellShardMat, sc: 1.3 * scale },
    ];
    for (const part of partSpecs) {
      const m = new THREE.Mesh(part.geo, part.mat);
      m.position.set(
        x + (Math.random() - 0.5) * 0.5,
        y + 0.55 * scale,
        z + (Math.random() - 0.5) * 0.5
      );
      m.scale.setScalar(part.sc);
      m.castShadow = true;
      this.group.add(m);

      const spreadA = Math.random() * Math.PI * 2;
      const spreadSpd = 3.5 + Math.random() * 6.5;
      this.ragdolls.push({
        mesh: m,
        limbs: [],
        vx: nx * (blastPower * 0.72) + Math.cos(spreadA) * spreadSpd,
        vy: 5.5 + Math.random() * 6.2,
        vz: nz * (blastPower * 0.72) + Math.sin(spreadA) * spreadSpd,
        angX: (Math.random() - 0.5) * 22,
        angY: (Math.random() - 0.5) * 22,
        angZ: (Math.random() - 0.5) * 22,
        radius: 0.18 * scale,
        bounces: 0,
        life: 0,
        maxLife: 5.5,
        isMainCorpse: false,
      });
    }

    // 3. Violent Crimson Splatter & Cracked Shell Shard Spray!
    const sprayCount = isPlayer ? 32 : 22;
    for (let i = 0; i < sprayCount; i++) {
      const isShard = i % 4 === 0;
      const mat = isShard ? shellShardMat : i % 2 === 0 ? goreBrightMat : goreDarkMat;
      const mesh = this.obtainMesh(isShard ? shardGeo : dropGeo, mat);
      if (!mesh) break;
      mesh.position.set(x, y + 0.55 * scale, z);

      const cone = (Math.random() - 0.5) * 1.6;
      const speed = 4.0 + Math.random() * (isPlayer ? 11.5 : 8.5);
      const a = Math.atan2(nz, nx) + cone;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * speed,
        vy: 3.0 + Math.random() * 7.2,
        vz: Math.sin(a) * speed,
        gravity: 21,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.45,
        startScale: (isShard ? 1.15 : 1.35) * scale,
        endScale: 0.15,
        spin: 14,
        leaveSplatter: !isShard && i % 3 === 0,
      });
    }

    // Immediate splatter pool beneath impact point
    this.spawnSplatterDecal(x, z, (0.95 + Math.random() * 0.55) * scale);
  }

  private spawnSplatterDecal(x: number, z: number, scale: number, lifeSec = 9.0): void {
    if (getTerrainHeight(x, z) < -0.12) return; // no pools under water
    while (this.decals.length >= this.maxDecals) {
      const old = this.decals.shift();
      if (old) this.group.remove(old.mesh);
    }
    const mesh = new THREE.Mesh(splatterGeo, splatterMat.clone());
    mesh.position.set(x, getTerrainHeight(x, z) + 0.045, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.set(scale * (0.8 + Math.random() * 0.5), 1, scale * (0.8 + Math.random() * 0.5));
    this.group.add(mesh);
    this.decals.push({ mesh, life: 0, maxLife: lifeSec });
  }

  public spawnBuriedGunMound(x: number, y: number, z: number): void {
    const mound = new THREE.Mesh(moundGeo, sandMat);
    mound.position.set(x, y - 0.02, z);
    mound.receiveShadow = true;
    this.group.add(mound);
    this.decals.push({ mesh: mound, life: 0, maxLife: 12.0 });
    this.spawnSandPuff(x, y, z, 7, 1.15);
  }

  public spawnAnimalDeathBurst(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    for (let i = 0; i < 14; i++) {
      const mat = i % 2 === 0 ? goreBrightMat : goreDarkMat;
      const mesh = this.obtainMesh(dropGeo, mat);
      if (!mesh) break;
      mesh.position.set(x, y + 0.3, z);
      const a = Math.atan2(dirZ, dirX) + (Math.random() - 0.5) * 2.2;
      const spd = 2.4 + Math.random() * 5.2;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 2.2 + Math.random() * 4.2,
        vz: Math.sin(a) * spd,
        gravity: 19,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.35,
        startScale: 0.95,
        endScale: 0.12,
        spin: 12,
        leaveSplatter: i % 3 === 0,
      });
    }
    this.spawnSplatterDecal(x, z, 0.75);
  }


  /** Dense smoke-bomb cloud: pooled soft sprites that grow, drift and fade. */
  public spawnSmokeCloud(x: number, y: number, z: number, radius: number, durationSec: number): void {
    const count = 44;
    for (let i = 0; i < count; i++) {
      if (this.cloudSprites.length >= 240) break;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius * 0.82;
      const mat = new THREE.SpriteMaterial({
        map: getSmokeSpriteTexture(),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(
        x + Math.cos(a) * r,
        y + 0.4 + Math.random() * 2.6,
        z + Math.sin(a) * r
      );
      const baseScale = 3.2 + Math.random() * 3.4;
      sprite.scale.setScalar(baseScale * 0.4);
      sprite.renderOrder = 6;
      this.group.add(sprite);
      this.cloudSprites.push({
        sprite,
        life: -Math.random() * 0.7, // staggered birth
        maxLife: durationSec,
        baseScale,
        driftX: (Math.random() - 0.5) * 0.5,
        driftZ: (Math.random() - 0.5) * 0.5,
        baseOpacity: 0.5 + Math.random() * 0.35,
      });
    }
  }


  /** Dark scorch mark where a coconut went off; fades over ~14s. */
  private spawnScorchDecal(x: number, z: number, radius: number): void {
    if (getTerrainHeight(x, z) < -0.12) return;
    while (this.decals.length >= this.maxDecals) {
      const old = this.decals.shift();
      if (old) this.group.remove(old.mesh);
    }
    const mat = new THREE.MeshBasicMaterial({
      color: 0x1d1712, transparent: true, opacity: 0.72, depthWrite: false,
    });
    const mesh = new THREE.Mesh(splatterGeo, mat);
    mesh.position.set(x, getTerrainHeight(x, z) + 0.04, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.set(radius * 1.15, 1, radius * 0.95);
    this.group.add(mesh);
    this.decals.push({ mesh, life: 0, maxLife: 14, baseOpacity: 0.72 });
  }

  /**
   * Lingering explosion aftermath: dark smoke column rising and
   * drifting for several seconds + low sandy dust cloud. Soft sprites,
   * shared cap with smoke-bomb clouds.
   */
  private spawnExplosionSmoke(x: number, y: number, z: number, radius: number): void {
    const column = 26;
    for (let i = 0; i < column; i++) {
      if (this.cloudSprites.length >= 240) break;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius * 0.42;
      const mat = new THREE.SpriteMaterial({
        map: getSmokeSpriteTexture(),
        color: i % 3 === 0 ? 0x6b5a48 : 0x3f3833,
        transparent: true, opacity: 0, depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x + Math.cos(a) * r, y + 0.5 + Math.random() * 2.2, z + Math.sin(a) * r);
      const baseScale = 3.4 + Math.random() * 3.8;
      sprite.scale.setScalar(baseScale * 0.4);
      sprite.renderOrder = 7;
      this.group.add(sprite);
      this.cloudSprites.push({
        sprite,
        life: -Math.random() * 0.9,
        maxLife: 3.6 + Math.random() * 2.2,
        baseScale,
        driftX: 0.55 + (Math.random() - 0.5) * 0.5,
        driftZ: (Math.random() - 0.5) * 0.5,
        baseOpacity: 0.34 + Math.random() * 0.2,
        rise: 1.15 + Math.random() * 0.7,
      });
    }
    const dust = 16;
    for (let i = 0; i < dust; i++) {
      if (this.cloudSprites.length >= 240) break;
      const a = Math.random() * Math.PI * 2;
      const r = radius * (0.35 + Math.random() * 0.75);
      const mat = new THREE.SpriteMaterial({
        map: getSmokeSpriteTexture(),
        color: 0xc9a86a,
        transparent: true, opacity: 0, depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x + Math.cos(a) * r, getTerrainHeight(x, z) + 0.7 + Math.random() * 1.1, z + Math.sin(a) * r);
      const baseScale = 4.2 + Math.random() * 4.2;
      sprite.scale.setScalar(baseScale * 0.4);
      sprite.renderOrder = 6;
      this.group.add(sprite);
      this.cloudSprites.push({
        sprite,
        life: -Math.random() * 0.35,
        maxLife: 2.2 + Math.random() * 1.3,
        baseScale,
        driftX: Math.cos(a) * (0.9 + Math.random()),
        driftZ: Math.sin(a) * (0.9 + Math.random()),
        baseOpacity: 0.22 + Math.random() * 0.14,
        rise: 0.35,
      });
    }
  }

  /** Coconut bomb explosion: big fireball, debris, smoke column, dust, scorch, shockwaves, flash. */
  public spawnExplosion(x: number, y: number, z: number, radius: number): void {
    // Stronger pooled flash (no new lights: pool is permanent).
    this.spawnFlash(0xff8c3a, 68, radius * 6.5, x, y + 1.6, z, 0.5);
    this.spawnFlash(0xffd76b, 34, radius * 3.5, x, y + 0.8, z, 0.22);

    // Two shockwave rings racing across the sand, second one delayed.
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      const ring = new THREE.Mesh(
        rippleGeo,
        new THREE.MeshBasicMaterial({
          color: ringIdx === 0 ? 0xffe9c4 : 0xd8c39a, transparent: true, opacity: 0.9,
          depthWrite: false, side: THREE.DoubleSide,
        })
      );
      ring.position.set(x, getTerrainHeight(x, z) + 0.12 + ringIdx * 0.05, z);
      ring.scale.setScalar(0.6);
      ring.visible = ringIdx === 0;
      this.group.add(ring);
      this.shockwaves.push({
        mesh: ring,
        life: ringIdx === 0 ? 0 : -0.16,
        maxLife: ringIdx === 0 ? 0.75 : 0.95,
        maxScale: radius * (ringIdx === 0 ? 3.1 : 2.3),
      });
    }

    // Fireball core: big hot puffs that bloom outward and die fast.
    for (let i = 0; i < 20; i++) {
      const mesh = this.obtainMesh(puffGeo, i % 3 === 0 ? flashMat : sparkMat);
      if (!mesh) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 5;
      mesh.position.set(x + Math.cos(a) * 0.5, y + 0.5 + Math.random() * 0.9, z + Math.sin(a) * 0.5);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 3.5 + Math.random() * 5,
        vz: Math.sin(a) * spd,
        gravity: -2.2, // fireball rises as it blooms
        life: 0,
        maxLife: 0.38 + Math.random() * 0.3,
        startScale: 2.1 + Math.random() * 1.4,
        endScale: 6.2 + Math.random() * 2.4,
        spin: 5,
      });
    }

    // Debris: coconut shell chunks, sand clods, sparks, dark smoke.
    for (let i = 0; i < 74; i++) {
      const kind = i % 6;
      const mesh = this.obtainMesh(
        kind === 0 ? shardGeo : kind <= 2 ? puffGeo : sparkGeo,
        kind === 0 ? coconutChunkMat
          : kind === 1 ? sandMat
          : kind === 2 ? darkSmokeMat
          : i % 2 === 0 ? flashMat : sparkMat
      );
      if (!mesh) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 15;
      mesh.position.set(x, y + 0.4, z);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 5 + Math.random() * 13,
        vz: Math.sin(a) * spd,
        gravity: kind === 2 ? -1.2 : 19,
        life: 0,
        maxLife: kind === 2 ? 1.8 : 0.65 + Math.random() * 0.7,
        startScale: kind === 2 ? 2.0 : 1.5,
        endScale: kind === 2 ? 5.2 : 0.08,
        spin: 15,
      });
    }
    this.spawnSandPuff(x, y, z, 24, 2.8);
    this.spawnExplosionSmoke(x, y, z, radius);
    this.spawnScorchDecal(x, z, radius * 0.62);
    this.spawnSplatterDecal(x, z, 1.6, 7);
  }

  /**
   * Lava fountain burst at the crater when the volcano erupts. The
   * continuous spit/bombs/slope splashes live in volcano.ts; this is
   * the opening explosion that sells the onset.
   */
  public spawnVolcanoEruption(x: number, y: number, z: number): void {
    this.spawnFlash(0xff7a26, 170, 150, x, y + 4, z, 0.85);
    // Molten blobs thrown skyward, raining back into the crater.
    for (let i = 0; i < 130; i++) {
      const mesh = this.obtainMesh(
        i % 3 === 0 ? shardGeo : sparkGeo,
        i % 4 === 0 ? flashMat : i % 2 === 0 ? sparkMat : emberMat
      );
      if (!mesh) break;
      const a = Math.random() * Math.PI * 2;
      const spd = Math.random() * 7;
      mesh.position.set(x + Math.cos(a) * 2.5, y + 1, z + Math.sin(a) * 2.5);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 17 + Math.random() * 17,
        vz: Math.sin(a) * spd,
        gravity: 19,
        life: 0,
        maxLife: 1.6 + Math.random() * 1.4,
        startScale: 1.6 + Math.random() * 1.6,
        endScale: 0.25,
        spin: 9,
      });
    }
    // Dark ash puffs billowing out of the crater.
    for (let i = 0; i < 40; i++) {
      const mesh = this.obtainMesh(puffGeo, darkSmokeMat);
      if (!mesh) break;
      const a = Math.random() * Math.PI * 2;
      mesh.position.set(x + Math.cos(a) * 3.5, y + 2 + Math.random() * 3, z + Math.sin(a) * 3.5);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * (1.5 + Math.random() * 3),
        vy: 6 + Math.random() * 6,
        vz: Math.sin(a) * (1.5 + Math.random() * 3),
        gravity: -1.4,
        life: 0,
        maxLife: 2.6 + Math.random() * 1.8,
        startScale: 3.2,
        endScale: 10.5,
        spin: 1.6,
      });
    }
    this.spawnExplosionSmoke(x, y, z, 13);
  }

  /** Fire trail embers shed by an airborne lava rock. */
  public spawnLavaTrail(x: number, y: number, z: number): void {
    for (let i = 0; i < 3; i++) {
      const mesh = this.obtainMesh(sparkGeo, i === 0 ? flashMat : emberMat);
      if (!mesh) return;
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.8,
        y + (Math.random() - 0.5) * 0.8,
        z + (Math.random() - 0.5) * 0.8
      );
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 0.6 + Math.random() * 1.2,
        vz: (Math.random() - 0.5) * 1.4,
        gravity: -0.6,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.4,
        startScale: 1.25,
        endScale: 0.05,
        spin: 7,
      });
    }
  }

  /** Lava rock impact: fireball, rock shards, smoke column, scorch. */
  public spawnVolcanoImpact(x: number, y: number, z: number, radius: number): void {
    this.spawnFlash(0xff8c3a, 74, radius * 7, x, y + 1.8, z, 0.5);
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      const ring = new THREE.Mesh(
        rippleGeo,
        new THREE.MeshBasicMaterial({
          color: ringIdx === 0 ? 0xffc98a : 0xd8c39a, transparent: true, opacity: 0.9,
          depthWrite: false, side: THREE.DoubleSide,
        })
      );
      ring.position.set(x, getTerrainHeight(x, z) + 0.12 + ringIdx * 0.05, z);
      ring.scale.setScalar(0.6);
      ring.visible = ringIdx === 0;
      this.group.add(ring);
      this.shockwaves.push({
        mesh: ring,
        life: ringIdx === 0 ? 0 : -0.14,
        maxLife: ringIdx === 0 ? 0.7 : 0.9,
        maxScale: radius * (ringIdx === 0 ? 2.9 : 2.1),
      });
    }
    for (let i = 0; i < 64; i++) {
      const kind = i % 5;
      const mesh = this.obtainMesh(
        kind === 0 ? shardGeo : kind <= 2 ? puffGeo : sparkGeo,
        kind === 0 ? darkSmokeMat
          : kind === 1 ? sandMat
          : kind === 2 ? darkSmokeMat
          : i % 2 === 0 ? flashMat : emberMat
      );
      if (!mesh) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 3.5 + Math.random() * 13;
      mesh.position.set(x, y + 0.4, z);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 5 + Math.random() * 12,
        vz: Math.sin(a) * spd,
        gravity: kind === 2 ? -1.2 : 19,
        life: 0,
        maxLife: kind === 2 ? 1.9 : 0.6 + Math.random() * 0.7,
        startScale: kind === 2 ? 2.1 : 1.55,
        endScale: kind === 2 ? 5.4 : 0.08,
        spin: 15,
      });
    }
    this.spawnSandPuff(x, y, z, 20, 2.6);
    this.spawnExplosionSmoke(x, y, z, radius);
    this.spawnScorchDecal(x, z, radius * 0.66);
  }

  /** Arcade confetti burst (King Crab crowning, golden crab kill). */
  public spawnConfetti(x: number, y: number, z: number, count = 60): void {
    for (let i = 0; i < count; i++) {
      const mesh = this.obtainMesh(confettiGeo, confettiMats[i % confettiMats.length]);
      if (!mesh) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 5;
      mesh.position.set(x, y + 1.2, z);
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 6 + Math.random() * 6,
        vz: Math.sin(a) * spd,
        gravity: 5.5, // flutter down
        life: 0,
        maxLife: 1.8 + Math.random() * 1.1,
        startScale: 1,
        endScale: 0.85,
        spin: 9,
      });
    }
  }

  /** Devil ember: orange-red mote rising off the transformed crab. */
  public spawnEmber(x: number, y: number, z: number): void {
    const mesh = this.obtainMesh(sparkGeo, emberMat);
    if (!mesh) return;
    mesh.position.set(x + (Math.random() - 0.5) * 0.9, y + 0.3 + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.9);
    this.particles.push({
      mesh,
      vx: (Math.random() - 0.5) * 0.7,
      vy: 1.6 + Math.random() * 1.3,
      vz: (Math.random() - 0.5) * 0.7,
      gravity: -0.9,
      life: 0,
      maxLife: 0.85,
      startScale: 1.1,
      endScale: 0.05,
      spin: 6,
    });
  }

  /** Golden sparkle trail puff. */
  public spawnSparkle(x: number, y: number, z: number): void {
    const mesh = this.obtainMesh(sparkGeo, sparkleMat);
    if (!mesh) return;
    mesh.position.set(x + (Math.random() - 0.5) * 0.7, y + 0.5 + Math.random() * 0.7, z + (Math.random() - 0.5) * 0.7);
    this.particles.push({
      mesh,
      vx: (Math.random() - 0.5) * 0.8,
      vy: 1.1 + Math.random() * 0.9,
      vz: (Math.random() - 0.5) * 0.8,
      gravity: -0.4,
      life: 0,
      maxLife: 0.75,
      startScale: 0.9,
      endScale: 0.05,
      spin: 8,
    });
  }

  public update(dt: number): void {
    // 1. Update muzzle flash lights
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life += dt;
      if (f.life >= f.maxLife) {
        // Return to the pool: intensity 0, parked under the island.
        // Never removed from the scene (light-count recompile hitch).
        f.light.intensity = 0;
        f.light.position.set(0, -50, 0);
        this.flashes.splice(i, 1);
      } else {
        f.light.intensity = f.peak * (1 - f.life / f.maxLife);
      }
    }

    // 2. Update physics ragdoll corpses & severed crab limbs!
    for (let i = this.ragdolls.length - 1; i >= 0; i--) {
      const r = this.ragdolls[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.group.remove(r.mesh);
        this.ragdolls.splice(i, 1);
        continue;
      }

      // Sink gently into sand during last 1.2s
      if (r.life > r.maxLife - 1.2) {
        r.mesh.position.y -= dt * 0.7;
        continue;
      }

      r.vy -= 26.0 * dt;
      r.mesh.position.x += r.vx * dt;
      r.mesh.position.y += r.vy * dt;
      r.mesh.position.z += r.vz * dt;

      r.mesh.rotation.x += r.angX * dt;
      r.mesh.rotation.y += r.angY * dt;
      r.mesh.rotation.z += r.angZ * dt;

      // Flail floppy legs dynamically based on speed
      const speed = Math.hypot(r.vx, r.vy, r.vz);
      if (r.limbs.length > 0 && speed > 0.4) {
        for (let l = 0; l < r.limbs.length; l++) {
          r.limbs[l].rotation.x = Math.sin(r.life * 24 + l * 1.9) * Math.min(1.1, speed * 0.14);
        }
      }

      const groundY = getTerrainHeight(r.mesh.position.x, r.mesh.position.z) + r.radius;
      if (r.mesh.position.y <= groundY) {
        r.mesh.position.y = groundY;
        if (Math.abs(r.vy) > 2.2) {
          // Bounce & skid violently across sand!
          r.vy = -r.vy * 0.42;
          r.vx *= 0.66;
          r.vz *= 0.66;
          r.angX *= 0.68;
          r.angY *= 0.68;
          r.angZ *= 0.68;
          r.bounces += 1;

          if (r.isMainCorpse && r.bounces <= 3) {
            this.spawnSandPuff(r.mesh.position.x, groundY - r.radius, r.mesh.position.z, 3, 0.8);
            this.spawnSplatterDecal(r.mesh.position.x, r.mesh.position.z, 0.7);
          }
        } else {
          // Settle & skid to a stop
          r.vy = 0;
          r.vx *= Math.max(0, 1 - dt * 6.5);
          r.vz *= Math.max(0, 1 - dt * 6.5);
          r.angX *= Math.max(0, 1 - dt * 7.5);
          r.angY *= Math.max(0, 1 - dt * 7.5);
          r.angZ *= Math.max(0, 1 - dt * 7.5);
        }
      }
    }

    // 3. Update particles (sand, smoke, sparks, gore spray)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.releaseMesh(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.life / p.maxLife;
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.spin * dt;
      p.mesh.rotation.y += p.spin * dt;

      if (p.leaveSplatter) {
        const gY = getTerrainHeight(p.mesh.position.x, p.mesh.position.z);
        if (p.mesh.position.y <= gY + 0.06) {
          this.spawnSplatterDecal(p.mesh.position.x, p.mesh.position.z, 0.45 + Math.random() * 0.4);
          this.releaseMesh(p.mesh);
          this.particles.splice(i, 1);
          continue;
        }
      }

      const sc = p.startScale + (p.endScale - p.startScale) * t;
      p.mesh.scale.setScalar(Math.max(0.01, sc));
    }

    // 4. Update bullet tracers & slash arcs
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life += dt;
      if (tr.life >= tr.maxLife) {
        this.group.remove(tr.line);
        if (tr.pooled) {
          if (this.tracerPool.length < 40) this.tracerPool.push(tr.line);
        } else {
          tr.line.geometry.dispose();
          (tr.line.material as THREE.Material).dispose();
        }
        this.tracers.splice(i, 1);
        continue;
      }
      const mat = tr.line.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - tr.life / tr.maxLife;
    }

    // 4b. Update wading ripples: expand + fade.
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.group.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.ripples.splice(i, 1);
        continue;
      }
      const t = r.life / r.maxLife;
      r.mesh.scale.setScalar(0.5 + t * 2.1);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
    }

    // 4c. Smoke-bomb cloud sprites: grow in, hold, fade out with the cloud.
    for (let i = this.cloudSprites.length - 1; i >= 0; i--) {
      const c = this.cloudSprites[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        this.group.remove(c.sprite);
        (c.sprite.material as THREE.SpriteMaterial).dispose();
        this.cloudSprites.splice(i, 1);
        continue;
      }
      if (c.life < 0) continue;
      const fadeIn = Math.min(1, c.life / 0.85);
      const fadeOut = Math.min(1, (c.maxLife - c.life) / 1.6);
      const mat = c.sprite.material as THREE.SpriteMaterial;
      mat.opacity = c.baseOpacity * fadeIn * fadeOut;
      const grow = 0.4 + 0.6 * Math.min(1, c.life / 1.4);
      c.sprite.scale.setScalar(c.baseScale * grow);
      c.sprite.position.x += c.driftX * dt;
      c.sprite.position.z += c.driftZ * dt;
      c.sprite.position.y += dt * (c.rise ?? 0.14);
    }

    // 4d. Explosion shockwave rings.
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      w.life += dt;
      if (w.life >= w.maxLife) {
        this.group.remove(w.mesh);
        (w.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      if (w.life < 0) { w.mesh.visible = false; continue; } // delayed ring
      w.mesh.visible = true;
      const t = w.life / w.maxLife;
      w.mesh.scale.setScalar(0.6 + (w.maxScale - 0.6) * (1 - (1 - t) * (1 - t)));
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - t);
    }

    // 5. Update decals (splatter pools & buried gun mounds)
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        this.group.remove(d.mesh);
        if (Array.isArray(d.mesh.material)) {
          d.mesh.material.forEach((m) => m.dispose());
        } else if (d.mesh.material !== sandMat) {
          d.mesh.material.dispose();
        }
        this.decals.splice(i, 1);
      } else if (d.life > d.maxLife - 2.0) {
        const fade = (d.maxLife - d.life) / 2.0;
        if (d.mesh.material === sandMat) {
          d.mesh.scale.setScalar(fade);
        } else {
          (d.mesh.material as THREE.MeshBasicMaterial).opacity = (d.baseOpacity ?? 0.78) * fade;
        }
      }
    }
  }
}
