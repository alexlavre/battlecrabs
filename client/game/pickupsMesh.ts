import * as THREE from 'three';
import { createStylizedMaterial, getWoodTexture } from './toonMaterials';

const boxWoodMat = createStylizedMaterial(0x5b341b, { map: getWoodTexture(), roughness: 0.82 });
const boxBrassMat = createStylizedMaterial(0xe3b13c, {
  roughness: 0.3,
  metalness: 0.78,
  emissive: 0x5c3c08,
  emissiveIntensity: 0.35,
});
const sgWoodMat = createStylizedMaterial(0x4a2512, { map: getWoodTexture(), roughness: 0.78 });
const sgIronMat = createStylizedMaterial(0x282d35, { roughness: 0.35, metalness: 0.82 });
const sgBrassMat = createStylizedMaterial(0xf0bd42, {
  roughness: 0.25,
  metalness: 0.85,
  emissive: 0x704208,
  emissiveIntensity: 0.4,
});

const ringGeo = new THREE.RingGeometry(0.95, 1.18, 24);
ringGeo.rotateX(-Math.PI / 2);

/**
 * Small weathered pirate ammo treasure box scattered around the island.
 */
export function buildAmmoBoxVisual(): { group: THREE.Group; ring: THREE.Mesh } {
  const group = new THREE.Group();

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.62, 0.78), boxWoodMat);
  base.position.y = 0.31;
  base.castShadow = true;
  base.receiveShadow = true;

  const lid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.39, 0.39, 1.15, 8, 1, false, 0, Math.PI),
    boxWoodMat
  );
  lid.rotation.z = Math.PI / 2;
  lid.position.y = 0.62;
  lid.castShadow = true;

  // Brass straps & glowing lock clasp
  const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.66, 0.82), boxBrassMat);
  strapL.position.set(-0.34, 0.33, 0);
  const strapR = strapL.clone();
  strapR.position.x = 0.34;

  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.12), boxBrassMat);
  lock.position.set(0, 0.56, 0.41);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xf6c445,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  ringMat.color.multiplyScalar(1.9);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.06;

  group.add(base, lid, strapL, strapR, lock, ring);
  return { group, ring };
}

/**
 * Detailed double-barrel / flared brass pirate blunderbuss shotgun model.
 */
export function buildBlunderbussShotgunModel(): THREE.Group {
  const g = new THREE.Group();

  // Heavy pirate shotgun stock & grip
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.65), sgWoodMat);
  stock.position.set(0, -0.02, -0.18);
  stock.rotation.x = 0.16;

  const forend = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.48), sgWoodMat);
  forend.position.set(0, 0.04, 0.28);

  // Twin side-by-side dark steel barrels
  const barrelGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.92, 8);
  barrelGeo.rotateX(Math.PI / 2);
  const barrelL = new THREE.Mesh(barrelGeo, sgIronMat);
  barrelL.position.set(-0.052, 0.12, 0.36);
  const barrelR = new THREE.Mesh(barrelGeo, sgIronMat);
  barrelR.position.set(0.052, 0.12, 0.36);

  // Wide flared blunderbuss brass bell muzzle & barrel band
  const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.09, 0.18, 10), sgBrassMat);
  flare.rotation.x = Math.PI / 2;
  flare.position.set(0, 0.12, 0.82);

  const band = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.16, 0.08), sgBrassMat);
  band.position.set(0, 0.1, 0.45);

  g.add(stock, forend, barrelL, barrelR, flare, band);
  return g;
}

/**
 * Special hovering & rotating island Shotgun pickup with crimson-gold beacon!
 */
export function buildShotgunPickupVisual(): {
  group: THREE.Group;
  weaponPivot: THREE.Group;
  ring: THREE.Mesh;
} {
  const group = new THREE.Group();

  const weaponPivot = new THREE.Group();
  weaponPivot.position.y = 1.05;
  const gun = buildBlunderbussShotgunModel();
  gun.scale.setScalar(1.65);
  gun.rotation.z = 0.2;
  weaponPivot.add(gun);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xff5647,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  ringMat.color.multiplyScalar(2.8);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.38, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.07;

  // Warm beacon point light so the rare shotgun stands out at golden hour!
  const glow = new THREE.PointLight(0xff7742, 3.2, 8);
  glow.position.set(0, 1.1, 0);

  group.add(weaponPivot, ring, glow);
  return { group, weaponPivot, ring };
}

// ---------------------------------------------------------------------------
// Easter egg: cigarette packs scattered by the shipwreck. Small red/white
// boxes with a procedural canvas label and a couple of loose cigarettes in
// the sand. Deliberately no beacon ring: finding them is the joke.
// ---------------------------------------------------------------------------

let cigPackLabelTex: THREE.CanvasTexture | null = null;
function getCigPackLabelTexture(): THREE.CanvasTexture {
  if (cigPackLabelTex) return cigPackLabelTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f4efe4';
  ctx.fillRect(0, 0, 128, 160);
  ctx.fillStyle = '#c1272d';
  ctx.fillRect(0, 0, 128, 52);
  ctx.fillRect(0, 118, 128, 42);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 25px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('CRAB', 64, 36);
  ctx.fillStyle = '#8e1f24';
  ctx.font = 'bold 19px Georgia, serif';
  ctx.fillText('FILTER', 64, 84);
  ctx.font = '11px Georgia, serif';
  ctx.fillStyle = '#5c5546';
  ctx.fillText('20 SMOKES', 64, 104);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px Georgia, serif';
  ctx.fillText('WRECK BRAND', 64, 143);
  cigPackLabelTex = new THREE.CanvasTexture(canvas);
  cigPackLabelTex.colorSpace = THREE.SRGBColorSpace;
  cigPackLabelTex.anisotropy = 4;
  return cigPackLabelTex;
}

const cigPackSideMat = createStylizedMaterial(0xc1272d, { roughness: 0.65 });
const cigPaperMat = createStylizedMaterial(0xf7f3e8, { roughness: 0.8 });
const cigFilterMat = createStylizedMaterial(0xd9a05b, { roughness: 0.8 });

export function buildCigarettePackVisual(): THREE.Group {
  const group = new THREE.Group();
  const labelMat = createStylizedMaterial(0xffffff, {
    map: getCigPackLabelTexture(),
    roughness: 0.6,
  });
  // Lying flat in the sand, label up: [side, side, top(label), bottom, side, side]
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.72), [
    cigPackSideMat,
    cigPackSideMat,
    labelMat,
    cigPackSideMat,
    cigPackSideMat,
    cigPackSideMat,
  ]);
  pack.position.y = 0.09;
  pack.rotation.z = 0.06;
  pack.castShadow = true;
  pack.receiveShadow = true;
  group.add(pack);

  // Two loose cigarettes spilled beside the pack.
  for (const [lx, lz, rot] of [
    [0.42, 0.18, 0.5],
    [0.36, -0.22, 1.15],
  ] as const) {
    const cig = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6), cigPaperMat);
    body.rotation.z = Math.PI / 2;
    const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.14, 6), cigFilterMat);
    filter.rotation.z = Math.PI / 2;
    filter.position.x = 0.27;
    cig.add(body, filter);
    cig.position.set(lx, 0.045, lz);
    cig.rotation.y = rot;
    group.add(cig);
  }
  return group;
}

const coconutMat = createStylizedMaterial(0x6b4423, { roughness: 0.85 });
const coconutDarkMat = createStylizedMaterial(0x3d2712, { roughness: 0.9 });
const fuseMat = createStylizedMaterial(0xd9c9a3, { roughness: 0.95 });

/** Coconut bomb pickup / projectile model: brown nut, three eyes, fuse. */
export function buildCoconutVisual(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const nut = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), coconutMat);
  nut.scale.set(1, 0.92, 1);
  nut.castShadow = true;
  g.add(nut);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 7, 6), coconutDarkMat);
    eye.position.set(Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.2);
    g.add(eye);
  }
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 6), fuseMat);
  fuse.position.set(0.08, 0.48, 0);
  fuse.rotation.z = -0.4;
  g.add(fuse);
  g.scale.setScalar(scale);
  return g;
}

export function buildCoconutPickupVisual(): { group: THREE.Group; ring: THREE.Mesh } {
  const group = new THREE.Group();
  const nut = buildCoconutVisual(1.35);
  nut.position.y = 0.55;
  group.add(nut);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xff9b35, transparent: true, opacity: 0.65,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.25, 26), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.07;
  group.add(ring);
  const glow = new THREE.PointLight(0xff9b35, 2.6, 8);
  glow.position.y = 1.0;
  group.add(glow);
  return { group, ring };
}

/** Smoke bomb canister projectile model. */
export function buildSmokeBombVisual(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.2, 0.55, 10),
    createStylizedMaterial(0x4a5560, { roughness: 0.45, metalness: 0.6 })
  );
  body.castShadow = true;
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.215, 0.215, 0.14, 10),
    createStylizedMaterial(0xf6c445, { roughness: 0.5 })
  );
  const pin = new THREE.Mesh(
    new THREE.TorusGeometry(0.12, 0.03, 6, 12),
    createStylizedMaterial(0xcbd6e0, { roughness: 0.3, metalness: 0.8 })
  );
  pin.position.y = 0.36;
  g.add(body, band, pin);
  return g;
}

/**
 * Supply drop crate: military crate under a striped parachute, red
 * flare glow, landing ring and a sky beam so the whole beach can
 * race for it. Lid flips open once claimed (engine animates).
 */
export function buildSupplyCrateVisual(): {
  group: THREE.Group;
  ring: THREE.Mesh;
  beam: THREE.Mesh;
  lid: THREE.Group;
  chute: THREE.Group;
} {
  const group = new THREE.Group();
  const crateMat = createStylizedMaterial(0x4a5a3a, { roughness: 0.7 });
  const crateDark = createStylizedMaterial(0x33402a, { roughness: 0.75 });
  const strapMat = createStylizedMaterial(0xd94f3d, { roughness: 0.55 });

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.05, 1.7), crateMat);
  base.position.y = 0.55;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);
  for (const sx of [-0.55, 0.55]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.1, 1.74), strapMat);
    strap.position.set(sx, 0.55, 0);
    group.add(strap);
  }
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.06),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  cross.position.set(0, 0.62, 0.87);
  const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.06),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  cross2.position.set(0, 0.62, 0.87);
  group.add(cross, cross2);

  const lid = new THREE.Group();
  lid.position.set(0, 1.08, -0.85);
  const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.16, 1.78), crateDark);
  lidMesh.position.set(0, 0.08, 0.85);
  lidMesh.castShadow = true;
  lid.add(lidMesh);
  group.add(lid);

  // Parachute canopy + strings (hidden once landed).
  const chute = new THREE.Group();
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(2.3, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.48),
    createStylizedMaterial(0xd94f3d, { roughness: 0.8 })
  );
  canopy.scale.y = 0.55;
  canopy.position.y = 3.4;
  chute.add(canopy);
  const canopyBand = new THREE.Mesh(
    new THREE.SphereGeometry(2.32, 14, 3, 0, Math.PI * 2, Math.PI * 0.36, Math.PI * 0.12),
    createStylizedMaterial(0xf4efe4, { roughness: 0.8 })
  );
  canopyBand.scale.y = 0.55;
  canopyBand.position.y = 3.4;
  chute.add(canopyBand);
  const stringMat = new THREE.MeshBasicMaterial({ color: 0x333333 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rim = new THREE.Vector3(Math.cos(a) * 2.15, 3.15, Math.sin(a) * 2.15);
    const anchor = new THREE.Vector3(Math.cos(a) * 0.7, 1.1, Math.sin(a) * 0.7);
    const dir = anchor.clone().sub(rim);
    const len = dir.length();
    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, len, 4), stringMat);
    str.position.copy(rim).addScaledVector(dir, 0.5);
    str.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    chute.add(str);
  }
  group.add(chute);

  // Red flare glow + landing ring + sky beam (map marker in 3D).
  const glow = new THREE.PointLight(0xff4433, 5, 13);
  glow.position.y = 1.6;
  group.add(glow);
  const flare = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff6655 }));
  flare.position.y = 1.35;
  group.add(flare);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xff5544, transparent: true, opacity: 0.8,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.85, 32), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.07;
  group.add(ring);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xff5544, transparent: true, opacity: 0.13,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 42, 12, 1, true), beamMat);
  beam.position.y = 21;
  group.add(beam);

  return { group, ring, beam, lid, chute };
}
