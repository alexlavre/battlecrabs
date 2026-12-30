import * as THREE from 'three';
import { GAME_CONSTANTS, SHELL_COLORS } from '../../shared/constants';
import type { CrabActionState, WeaponVisualState } from '../../shared/protocol';
import type { CrabClassId } from '../../shared/constants';
import { buildBlunderbussShotgunModel, buildCoconutVisual } from './pickupsMesh';
import {
  addToonOutline,
  createStylizedMaterial,
  getShellTexture,
  getWoodTexture,
} from './toonMaterials';

// Unique mottled volcanic-crimson chitin crab materials (mature, painterly stylized look!)
const shellTex = getShellTexture();
const shellMat = createStylizedMaterial(
  0xd45238,
  {
    map: shellTex,
    roughness: 0.38,
    metalness: 0.1,
  },
  0.42
);
const ridgeMat = createStylizedMaterial(0x8e271c, { roughness: 0.5, metalness: 0.08 });
const shellBellyMat = createStylizedMaterial(0xd9a87e, { roughness: 0.72 });
const legMat = createStylizedMaterial(0xa83223, { roughness: 0.55 });
const legTipMat = createStylizedMaterial(0x521914, { roughness: 0.65 });
const eyeWhiteMat = createStylizedMaterial(0xf2ece0, { roughness: 0.3 });
const pupilMat = new THREE.MeshBasicMaterial({ color: 0x120d0c });

const pistolWoodMat = createStylizedMaterial(0x522c17, { map: getWoodTexture(), roughness: 0.8 });
const pistolMetalMat = createStylizedMaterial(0x2e343c, { roughness: 0.4, metalness: 0.75 });
const pistolBrassMat = createStylizedMaterial(0xd4a438, { roughness: 0.32, metalness: 0.8 });

const knifeBladeMat = createStylizedMaterial(0xcbd6e0, { roughness: 0.25, metalness: 0.85 });
const knifeHiltMat = createStylizedMaterial(0x472916, { roughness: 0.85 });
const sandMoundMat = createStylizedMaterial(0xd4b685, { roughness: 0.92 });

// Easter-egg cigarette (held in the left claw while smoking / buffed)
const cigPaperMat = createStylizedMaterial(0xf7f3e8, { roughness: 0.8 });
const cigFilterMat = createStylizedMaterial(0xd9a05b, { roughness: 0.8 });
const cigEmberMat = new THREE.MeshBasicMaterial({ color: 0xff7a26 });

// Shared primitive geometries
const bodyGeo = new THREE.SphereGeometry(0.68, 16, 12);
bodyGeo.scale(1.22, 0.58, 0.96);

const ridgeGeo = new THREE.BoxGeometry(0.95, 0.14, 0.22);
const bellyGeo = new THREE.SphereGeometry(0.58, 10, 8);
bellyGeo.scale(1.08, 0.42, 0.88);

const eyeStalkGeo = new THREE.CylinderGeometry(0.05, 0.068, 0.32, 6);
const eyeBallGeo = new THREE.SphereGeometry(0.135, 10, 8);
const pupilGeo = new THREE.SphereGeometry(0.068, 8, 6);

const armGeo = new THREE.CylinderGeometry(0.085, 0.1, 0.44, 6);
const clawGeo = new THREE.SphereGeometry(0.24, 10, 8);
clawGeo.scale(1.12, 0.82, 1.38);
const pincerGeo = new THREE.ConeGeometry(0.11, 0.34, 6);

// Articulated 2-segment crab leg (upper femur + angled lower shin tip so walking motion is super clear!)
const upperLegGeo = new THREE.CylinderGeometry(0.055, 0.072, 0.44, 6);
upperLegGeo.rotateZ(Math.PI / 2);
upperLegGeo.translate(0.22, 0, 0);

const lowerLegGeo = new THREE.ConeGeometry(0.058, 0.56, 6);
lowerLegGeo.rotateZ(Math.PI);
lowerLegGeo.translate(0, -0.28, 0);

const sandMoundGeo = new THREE.ConeGeometry(0.64, 0.42, 9);
sandMoundGeo.translate(0, 0.18, 0);

const burrowMoundGeo = new THREE.SphereGeometry(0.95, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
burrowMoundGeo.scale(1.18, 0.58, 1.18);

const shadowGeo = new THREE.CircleGeometry(0.92, 14);
shadowGeo.rotateX(-Math.PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({
  color: 0x1f1710,
  transparent: true,
  opacity: 0.3,
  depthWrite: false,
});

function buildFlintlockPistol(): THREE.Group {
  const g = new THREE.Group();

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.15), pistolWoodMat);
  grip.position.set(0, -0.1, -0.14);
  grip.rotation.x = 0.45;

  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.13, 0.48), pistolWoodMat);
  stock.position.set(0, 0.04, 0.12);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.68, 8), pistolMetalMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.11, 0.25);

  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.06, 0.1, 8), pistolBrassMat);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.11, 0.58);

  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.08, 7, 6), pistolBrassMat);
  pommel.position.set(0, -0.25, -0.22);

  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.08), pistolBrassMat);
  hammer.position.set(0.04, 0.17, -0.02);
  hammer.rotation.x = -0.35;

  g.add(grip, stock, barrel, muzzle, pommel, hammer);
  return g;
}

const gunDarkMat = createStylizedMaterial(0x22262e, { roughness: 0.35, metalness: 0.8 });
const gunOliveMat = createStylizedMaterial(0x4a5238, { roughness: 0.6, metalness: 0.3 });

/** Scout sniper rifle: long barrel, scope tube, bipod-ish stock. */
function buildSniperRifle(): THREE.Group {
  const g = new THREE.Group();
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.2, 0.72), gunOliveMat);
  stock.position.set(0, -0.02, -0.22);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.35, 8), gunDarkMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.1, 0.55);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8), gunDarkMat);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.1, 1.24);
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.42, 8), gunDarkMat);
  scope.rotation.x = Math.PI / 2;
  scope.position.set(0, 0.24, 0.02);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 8),
    new THREE.MeshBasicMaterial({ color: 0x7fd4ff }));
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, 0.24, 0.24);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.24, 0.16), gunDarkMat);
  mag.position.set(0, -0.16, 0.12);
  mag.rotation.x = 0.25;
  g.add(stock, barrel, muzzle, scope, lens, mag);
  return g;
}

/** Tank M16: boxy receiver, carry handle, curved mag, handguard. */
function buildM16(): THREE.Group {
  const g = new THREE.Group();
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.62), gunDarkMat);
  receiver.position.set(0, 0.02, 0.05);
  const handguard = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.55, 8), gunOliveMat);
  handguard.rotation.x = Math.PI / 2;
  handguard.position.set(0, 0.06, 0.58);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6), gunDarkMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.06, 1.0);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.4), gunDarkMat);
  handle.position.set(0, 0.18, 0.02);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.15), gunDarkMat);
  mag.position.set(0, -0.2, 0.18);
  mag.rotation.x = 0.35;
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.4), gunOliveMat);
  stock.position.set(0, -0.01, -0.42);
  g.add(receiver, handguard, barrel, handle, mag, stock);
  return g;
}

/** Assassin silenced pistol: flintlock silhouette + fat suppressor. */
function buildSilencedPistol(): THREE.Group {
  const g = buildFlintlockPistol();
  const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.5, 10), gunDarkMat);
  suppressor.rotation.x = Math.PI / 2;
  suppressor.position.set(0, 0.11, 0.85);
  g.add(suppressor);
  return g;
}

function buildCigarette(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.4, 6), cigPaperMat);
  body.rotation.x = Math.PI / 2;
  const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.13, 6), cigFilterMat);
  filter.rotation.x = Math.PI / 2;
  filter.position.z = -0.25;
  const ember = new THREE.Mesh(new THREE.SphereGeometry(0.042, 6, 5), cigEmberMat);
  ember.position.z = 0.21;
  g.add(body, filter, ember);
  return g;
}

function buildSmallKnife(): THREE.Group {
  const g = new THREE.Group();

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.26, 6), knifeHiltMat);
  handle.rotation.x = Math.PI / 2;
  handle.position.set(0, 0, -0.06);

  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.06), pistolBrassMat);
  guard.position.set(0, 0, 0.08);

  const blade = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.54, 4), knifeBladeMat);
  blade.scale.set(0.42, 1, 1.18);
  blade.rotation.x = Math.PI / 2;
  blade.position.set(0, 0, 0.36);

  g.add(handle, guard, blade);
  return g;
}

interface LegRig {
  hip: THREE.Group;
  knee: THREE.Group;
  side: -1 | 1;
}


// ---- Unlockable hats + King Crab crown (index matches shared HATS) ------
const goldMat = createStylizedMaterial(0xf0bd42, {
  roughness: 0.25, metalness: 0.85, emissive: 0x704208, emissiveIntensity: 0.45,
});
const blackMat = createStylizedMaterial(0x17181c, { roughness: 0.4 });
const partyMat = createStylizedMaterial(0xff5a8a, { roughness: 0.6 });
const haloMat = new THREE.MeshBasicMaterial({ color: 0xffe98a });

function buildCrown(): THREE.Group {
  const g = new THREE.Group();
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.2, 10, 1, true), goldMat);
  g.add(band);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.26, 5), goldMat);
    spike.position.set(Math.cos(a) * 0.34, 0.2, Math.sin(a) * 0.34);
    g.add(spike);
  }
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6),
    createStylizedMaterial(0xd91c26, { roughness: 0.2, emissive: 0x5c0810, emissiveIntensity: 0.6 }));
  jewel.position.set(0, 0.02, 0.38);
  g.add(jewel);
  return g;
}

function buildHat(idx: number): THREE.Group | null {
  const g = new THREE.Group();
  switch (idx) {
    case 1: { // party hat
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.72, 10), partyMat);
      cone.position.y = 0.34;
      cone.rotation.z = 0.14;
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6),
        createStylizedMaterial(0xffffff, { roughness: 0.9 }));
      pom.position.set(-0.1, 0.72, 0);
      g.add(cone, pom);
      return g;
    }
    case 2: { // sunglasses over the eyestalks
      for (const side of [-1, 1]) {
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.05), blackMat);
        lens.position.set(side * 0.3, 0.02, 0.16);
        g.add(lens);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.05), blackMat);
      bridge.position.set(0, 0.06, 0.16);
      g.add(bridge);
      g.position.set(0, 0.52, 0.42);
      return g;
    }
    case 3: { // pirate hat
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.56, 0.07, 12), blackMat);
      brim.scale.set(1, 1, 0.82);
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 7), blackMat);
      top.scale.set(1, 0.62, 0.85);
      top.position.y = 0.1;
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6),
        createStylizedMaterial(0xf2ece0, { roughness: 0.7 }));
      skull.position.set(0, 0.12, 0.36);
      g.add(brim, top, skull);
      g.rotation.x = -0.08;
      return g;
    }
    case 4: { // halo
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 8, 22), haloMat);
      ring.rotation.x = Math.PI / 2 - 0.18;
      ring.position.y = 0.42;
      g.add(ring);
      return g;
    }
    case 5:
      return buildCrown();
    default:
      return null;
  }
}

// ---- THE DEVIL (karma transformation: 2 animal kills) -------------
const devilHornMat = createStylizedMaterial(0x2a0d12, {
  roughness: 0.35, emissive: 0x8f0f1d, emissiveIntensity: 0.55,
});
const devilWingMat = createStylizedMaterial(0x3d0a14, {
  roughness: 0.6, side: THREE.DoubleSide, emissive: 0x5c0810, emissiveIntensity: 0.4,
});
const devilEyeMat = new THREE.MeshBasicMaterial({ color: 0xff2a1e });

function buildDevilGear(): THREE.Group {
  const g = new THREE.Group();
  // Curved horns sweeping back from the shell.
  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.72, 7), devilHornMat);
    horn.position.set(side * 0.42, 0.62, 0.18);
    horn.rotation.z = -side * 0.55;
    horn.rotation.x = -0.5;
    horn.castShadow = true;
    const hornTip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.4, 6), devilHornMat);
    hornTip.position.set(side * 0.66, 0.82, -0.08);
    hornTip.rotation.z = -side * 1.05;
    hornTip.rotation.x = -0.9;
    g.add(horn, hornTip);
    // Glowing ember eyes over the eyestalks.
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 7), devilEyeMat);
    eye.position.set(side * 0.34, 0.56, 0.56);
    g.add(eye);
    // Bat wing: two membrane triangles on a bony arm, angled up/back.
    const wing = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.15, 6), devilHornMat);
    arm.rotation.z = side * 1.15;
    arm.position.set(side * 0.5, 0.32, 0);
    wing.add(arm);
    const membrane = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.25, 4), devilWingMat);
    membrane.scale.set(1, 1, 0.12);
    membrane.position.set(side * 0.72, 0.05, -0.18);
    membrane.rotation.z = side * 2.25;
    membrane.castShadow = true;
    wing.add(membrane);
    wing.position.set(side * 0.55, 0.34, -0.42);
    wing.rotation.y = -side * 0.35;
    g.add(wing);
  }
  // Spade-tipped tail curling up behind the shell.
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, 0.95, 6), devilHornMat);
  tail.position.set(0, 0.28, -0.95);
  tail.rotation.x = 0.85;
  const spade = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.34, 4), devilHornMat);
  spade.scale.set(1, 1, 0.35);
  spade.position.set(0, 0.72, -1.28);
  spade.rotation.x = 0.4;
  g.add(tail, spade);
  return g;
}

// ---- Meme egg gear ---------------------------------------------------
// Konami pixel sunglasses: staircase "deal with it" shades from boxes.
const pixelShadeMat = new THREE.MeshBasicMaterial({ color: 0x0a0a0c });
function buildPixelShades(): THREE.Group {
  const g = new THREE.Group();
  const px = 0.11;
  // 8-wide pixel pattern, two rows + staircase temples.
  const rows = [
    'XXXXXXXX',
    '.XXXXXX.',
    '..X..X..',
  ];
  rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      if (row[rx] !== 'X') continue;
      const cell = new THREE.Mesh(new THREE.BoxGeometry(px, px, 0.05), pixelShadeMat);
      cell.position.set((rx - 3.5) * px, (1 - ry) * px, 0);
      g.add(cell);
    }
  });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const temple = new THREE.Mesh(new THREE.BoxGeometry(px, px, px), pixelShadeMat);
      temple.position.set(side * 4 * px, px - i * px * 0.6, -i * px);
      g.add(temple);
    }
  }
  g.position.set(0, 0.58, 0.6);
  g.rotation.x = -0.08;
  return g;
}

// Monday coffee crab: takeaway cup, tiny tie, eye bags. He is tired.
const coffeeCupMat = createStylizedMaterial(0xf4efe4, { roughness: 0.7 });
const coffeeSleeveMat = createStylizedMaterial(0xb07a45, { roughness: 0.85 });
const tieMat = createStylizedMaterial(0x37507a, { roughness: 0.6 });
const eyeBagMat = createStylizedMaterial(0x4a3a34, { roughness: 0.95 });
function buildCoffeeGear(): { group: THREE.Group; cup: THREE.Group } {
  const g = new THREE.Group();
  // Eye bags under both eyestalks.
  for (const side of [-1, 1]) {
    const bag = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), eyeBagMat);
    bag.scale.set(1.15, 0.45, 0.6);
    bag.position.set(side * 0.34, 0.44, 0.55);
    g.add(bag);
  }
  // Tiny office tie on the chest.
  const knot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.07), tieMat);
  knot.position.set(0, 0.18, 0.68);
  const blade = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 4), tieMat);
  blade.scale.set(1, 1, 0.35);
  blade.rotation.x = Math.PI;
  blade.position.set(0, -0.08, 0.7);
  g.add(knot, blade);
  // Takeaway coffee cup (attached to the right claw by the caller).
  const cup = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.11, 0.42, 12), coffeeCupMat);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.125, 0.18, 12), coffeeSleeveMat);
  sleeve.position.y = -0.02;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 12), coffeeSleeveMat);
  lid.position.y = 0.24;
  cup.add(body, sleeve, lid);
  return { group: g, cup };
}

// Cinematic-join parachute: striped canopy + strings, built once per
// crab visual and only shown while state === 'parachuting'. Shared
// geometries/materials; the canopy never LODs away (a descending crab
// is a readable event for the whole beach).
const canopyGeo = new THREE.SphereGeometry(1.55, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
canopyGeo.scale(1, 0.62, 1);
const canopyMatA = createStylizedMaterial(0xe8433a, { roughness: 0.75, side: THREE.DoubleSide });
const canopyMatB = createStylizedMaterial(0xf6ead2, { roughness: 0.75, side: THREE.DoubleSide });
const stringMat = new THREE.MeshBasicMaterial({ color: 0x3a2c20 });
const stringGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 4);
stringGeo.translate(0, 0.5, 0);

function buildParachute(): THREE.Group {
  const g = new THREE.Group();
  // Alternating gore panels: two half-canopies offset by a panel step.
  for (let i = 0; i < 8; i++) {
    const panel = new THREE.Mesh(
      new THREE.SphereGeometry(1.55, 4, 8, (i / 8) * Math.PI * 2, Math.PI / 4, 0, Math.PI * 0.52),
      i % 2 === 0 ? canopyMatA : canopyMatB
    );
    panel.scale.y = 0.62;
    panel.castShadow = true;
    g.add(panel);
  }
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), canopyMatA);
  cap.position.y = 0.94;
  g.add(cap);
  // Strings from canopy rim down to the claws.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rim = new THREE.Vector3(Math.cos(a) * 1.48, 0.12, Math.sin(a) * 1.48);
    const hand = new THREE.Vector3(i % 2 === 0 ? -0.55 : 0.55, -1.55, 0.25);
    const dir = hand.clone().sub(rim);
    const len = dir.length();
    const str = new THREE.Mesh(stringGeo, stringMat);
    str.position.copy(rim);
    str.scale.y = len;
    str.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(str);
  }
  g.position.y = 2.35;
  g.visible = false;
  return g;
}

export class CrabVisual {
  public readonly root: THREE.Group;
  private readonly bodyPivot: THREE.Group;
  private readonly leftClaw: THREE.Group;
  private readonly rightClaw: THREE.Group;
  private readonly leftLegs: LegRig[] = [];
  private readonly rightLegs: LegRig[] = [];
  private readonly pistolInClaw: THREE.Group;
  private readonly sniperInClaw: THREE.Group;
  private readonly m16InClaw: THREE.Group;
  private readonly silencedInClaw: THREE.Group;
  private readonly tankPlates: THREE.Group;
  private readonly shotgunInClaw: THREE.Group;
  private readonly knifeInClaw: THREE.Group;
  private readonly cigaretteInClaw: THREE.Group;
  private readonly coconutInClaw: THREE.Group;
  private readonly droppedPistol: THREE.Group;
  private readonly droppedShotgun: THREE.Group;
  private readonly buryMound: THREE.Mesh;
  private readonly burrowMound: THREE.Mesh;
  private readonly groundShadow: THREE.Mesh;
  private readonly parachute: THREE.Group;

  private chatSprite: THREE.Sprite | null = null;
  private currentChatText = '';

  // Distance LOD (perf): a crab is ~34 visible meshes, so 25 NPC crabs is
  // ~4,600 draw calls + shadow casters. Beyond ~42 units the small parts
  // (eyes, ridges, belly, pincers, legs) are sub-pixel anyway, so the engine
  // hides them and update() skips leg/body animation. Shell, claw bulbs,
  // weapon and ground shadow ALWAYS stay visible: spotting a gun in a claw
  // across the island is core gameplay and must not LOD away.
  private detailParts: THREE.Object3D[] = [];
  public lodFar = false;

  public setLodFar(far: boolean): void {
    if (far === this.lodFar) return;
    this.lodFar = far;
    for (const part of this.detailParts) part.visible = !far;
    if (far) {
      // Neutral pose so a crab does not freeze mid-flail when it goes far.
      this.bodyPivot.rotation.set(0, 0, 0);
      this.bodyPivot.scale.set(1, 1, 1);
      this.leftClaw.rotation.set(0, 0, 0);
      this.rightClaw.rotation.set(0, 0, 0);
    }
  }

  private hpSprite: THREE.Sprite | null = null;
  private hpCanvas: HTMLCanvasElement | null = null;
  private hpTex: THREE.CanvasTexture | null = null;
  private renderedHp = -1;

  public targetX = 0;
  public targetY = 0;
  public targetZ = 0;
  public targetRotY = 0;
  public scale = 1;
  public hp = 100;
  public maxHp = 100;
  public state: CrabActionState = 'idle';
  public weapon: WeaponVisualState = 'hidden';
  public buryProgress = 0;
  public smokeBuffed = false;
  public coconutCooking = false; // lit coconut in the left claw (visible tell)
  public parachuting = false; // cinematic-join drop (canopy visible to all)
  public isGolden = false;
  public isDevil = false;
  public isCoffee = false;
  public konamiShades = false;
  public crabClass: CrabClassId = 'assassin';
  public camo = false; // assassin crouch camouflage (server flag)
  public armor = 0;
  private camoApplied = false;
  private camoMats: Array<{ mesh: THREE.Mesh; orig: THREE.Material | THREE.Material[]; clone: THREE.Material }> = [];
  private renderedArmor = -1;
  private ownShellMat: THREE.MeshStandardMaterial;
  private hatGroup: THREE.Group | null = null;
  private crownGroup: THREE.Group | null = null;
  private cosmeticsKey = '';
  private devilGroup: THREE.Group | null = null;
  private shadesGroup: THREE.Group | null = null;
  private coffeeGroup: THREE.Group | null = null;
  private coffeeCup: THREE.Group | null = null;

  private prevPosX = 0;
  private prevPosZ = 0;
  private hasPrevPos = false;
  private smoothSpeed = 0;

  private animPhase = Math.random() * Math.PI * 2;
  private rollAngle = 0;
  private slashAnim = 0;
  private recoilAnim = 0;
  private hitFlinch = 0;
  private burrowDepth = 0; // 0 = above sand, 1 = fully hidden underground!

  constructor(scale: number) {
    this.scale = scale;
    this.root = new THREE.Group();

    this.groundShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.groundShadow.position.y = 0.03;
    this.root.add(this.groundShadow);

    this.bodyPivot = new THREE.Group();
    this.bodyPivot.position.y = 0.52;
    this.root.add(this.bodyPivot);

    // Per-crab shell material so unlockable colors / King gold / golden
    // crab tint only this crab (geometry and texture stay shared).
    this.ownShellMat = shellMat.clone();
    // Armored mottled carapace + subtle dorsal chitin ridges
    const shell = new THREE.Mesh(bodyGeo, this.ownShellMat);
    shell.castShadow = true;
    shell.receiveShadow = true;
    addToonOutline(shell, 1.045);
    this.bodyPivot.add(shell);

    const ridge1 = new THREE.Mesh(ridgeGeo, ridgeMat);
    ridge1.position.set(0, 0.34, -0.05);
    ridge1.scale.set(0.85, 0.8, 1.1);
    const ridge2 = new THREE.Mesh(ridgeGeo, ridgeMat);
    ridge2.position.set(0, 0.28, -0.34);
    ridge2.scale.set(0.62, 0.75, 0.9);
    this.bodyPivot.add(ridge1, ridge2);
    this.detailParts.push(ridge1, ridge2);

    const belly = new THREE.Mesh(bellyGeo, shellBellyMat);
    belly.position.y = -0.14;
    this.bodyPivot.add(belly);
    this.detailParts.push(belly);

    // Expressive stalked crab eyes (sleeker proportions)
    for (const side of [-1, 1]) {
      const stalk = new THREE.Mesh(eyeStalkGeo, ridgeMat);
      stalk.position.set(side * 0.3, 0.34, 0.44);
      stalk.rotation.z = -side * 0.2;
      stalk.rotation.x = 0.22;

      const eye = new THREE.Mesh(eyeBallGeo, eyeWhiteMat);
      eye.position.set(0, 0.18, 0.02);

      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.position.set(0, 0.01, 0.1);
      eye.add(pupil);

      stalk.add(eye);
      this.bodyPivot.add(stalk);
      this.detailParts.push(stalk);
    }

    // Articulated Pincers
    this.leftClaw = this.createClaw(-1);
    this.leftClaw.position.set(-0.64, 0.04, 0.42);
    this.bodyPivot.add(this.leftClaw);

    this.rightClaw = this.createClaw(1);
    this.rightClaw.position.set(0.64, 0.04, 0.42);
    this.bodyPivot.add(this.rightClaw);

    // Hidden Pirate Pistol
    this.pistolInClaw = buildFlintlockPistol();
    this.pistolInClaw.position.set(0.08, 0.14, 0.42);
    this.pistolInClaw.scale.setScalar(1.38);
    this.pistolInClaw.visible = false;
    this.rightClaw.add(this.pistolInClaw);

    // Special Double-Barrel Blunderbuss Shotgun
    this.shotgunInClaw = buildBlunderbussShotgunModel();
    this.shotgunInClaw.position.set(0.04, 0.16, 0.36);
    this.shotgunInClaw.scale.setScalar(1.22);
    this.shotgunInClaw.visible = false;
    this.rightClaw.add(this.shotgunInClaw);

    // Class weapons (Scout sniper / Tank M16 / Assassin silenced)
    this.sniperInClaw = buildSniperRifle();
    this.sniperInClaw.position.set(0.06, 0.18, 0.3);
    this.sniperInClaw.scale.setScalar(1.25);
    this.sniperInClaw.visible = false;
    this.rightClaw.add(this.sniperInClaw);
    this.m16InClaw = buildM16();
    this.m16InClaw.position.set(0.06, 0.16, 0.32);
    this.m16InClaw.scale.setScalar(1.2);
    this.m16InClaw.visible = false;
    this.rightClaw.add(this.m16InClaw);
    this.silencedInClaw = buildSilencedPistol();
    this.silencedInClaw.position.set(0.08, 0.14, 0.42);
    this.silencedInClaw.scale.setScalar(1.3);
    this.silencedInClaw.visible = false;
    this.rightClaw.add(this.silencedInClaw);
    // Tank shell plates (class tell, visible even with gun buried)
    this.tankPlates = new THREE.Group();
    for (const [px, pz, ry] of [[-0.42, 0.1, 0.5], [0.42, 0.1, -0.5], [0, -0.42, 0]] as const) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.62),
        createStylizedMaterial(0x5a6470, { roughness: 0.35, metalness: 0.85 }));
      plate.position.set(px, 0.36, pz);
      plate.rotation.y = ry;
      plate.rotation.z = px * 0.55;
      this.tankPlates.add(plate);
    }
    this.tankPlates.visible = false;
    this.bodyPivot.add(this.tankPlates);

    // Small Pirate Knife
    this.knifeInClaw = buildSmallKnife();
    this.knifeInClaw.position.set(0.06, 0.12, 0.42);
    this.knifeInClaw.scale.setScalar(1.32);
    this.knifeInClaw.visible = false;
    this.rightClaw.add(this.knifeInClaw);

    // Easter-egg cigarette in the LEFT claw (right claw keeps the weapon)
    this.cigaretteInClaw = buildCigarette();
    this.cigaretteInClaw.position.set(-0.04, 0.16, 0.62);
    this.cigaretteInClaw.rotation.x = -0.25;
    this.cigaretteInClaw.visible = false;
    this.leftClaw.add(this.cigaretteInClaw);

    // Cooking coconut bomb in the LEFT claw while [H] is held: a lit,
    // sparking tell everyone can see (never LODs away, like weapons).
    this.coconutInClaw = buildCoconutVisual(0.95);
    this.coconutInClaw.position.set(-0.02, 0.34, 0.5);
    this.coconutInClaw.visible = false;
    this.leftClaw.add(this.coconutInClaw);

    // Dropped firearm + growing sand mound during Hold-E bury
    this.droppedPistol = buildFlintlockPistol();
    this.droppedPistol.position.set(0.05, 0.14, 1.05);
    this.droppedPistol.rotation.set(0, 0.65, Math.PI / 2);
    this.droppedPistol.scale.setScalar(1.42);
    this.droppedPistol.visible = false;
    this.root.add(this.droppedPistol);

    this.droppedShotgun = buildBlunderbussShotgunModel();
    this.droppedShotgun.position.set(0.05, 0.16, 1.08);
    this.droppedShotgun.rotation.set(0, 0.55, Math.PI / 2);
    this.droppedShotgun.scale.setScalar(1.28);
    this.droppedShotgun.visible = false;
    this.root.add(this.droppedShotgun);

    this.buryMound = new THREE.Mesh(sandMoundGeo, sandMoundMat);
    this.buryMound.position.set(0.05, 0.02, 1.05);
    this.buryMound.visible = false;
    this.root.add(this.buryMound);

    // Distinct centered sand burrow dome when player hides completely under the sand!
    this.burrowMound = new THREE.Mesh(burrowMoundGeo, sandMoundMat);
    this.burrowMound.position.set(0, -0.04, 0);
    this.burrowMound.receiveShadow = true;
    this.burrowMound.visible = false;
    this.root.add(this.burrowMound);

    // Six articulated 2-segment crab legs clearly protruding to both sides!
    const legZOffsets = [0.24, -0.02, -0.28];
    for (let i = 0; i < 3; i++) {
      const lRig = this.createArticulatedLeg(-1, legZOffsets[i]);
      this.bodyPivot.add(lRig.hip);
      this.leftLegs.push(lRig);
      this.detailParts.push(lRig.hip);

      const rRig = this.createArticulatedLeg(1, legZOffsets[i]);
      this.bodyPivot.add(rRig.hip);
      this.rightLegs.push(rRig);
      this.detailParts.push(rRig.hip);
    }

    this.parachute = buildParachute();
    this.root.add(this.parachute);

    this.root.scale.setScalar(scale);
  }

  private createArticulatedLeg(side: -1 | 1, zOffset: number): LegRig {
    const hip = new THREE.Group();
    hip.position.set(side * 0.64, -0.04, zOffset);

    const upper = new THREE.Mesh(upperLegGeo, legMat);
    upper.scale.x = side; // points outward left (-1) or right (+1)
    upper.castShadow = true;
    hip.add(upper);

    const knee = new THREE.Group();
    knee.position.set(side * 0.42, 0, 0);
    const lower = new THREE.Mesh(lowerLegGeo, legTipMat);
    lower.rotation.z = side * 0.24;
    lower.castShadow = true;
    knee.add(lower);
    hip.add(knee);

    return { hip, knee, side };
  }

  private createClaw(side: number): THREE.Group {
    const g = new THREE.Group();
    const arm = new THREE.Mesh(armGeo, legMat);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(side * 0.06, 0, 0.14);
    g.add(arm);

    const bulb = new THREE.Mesh(clawGeo, this.ownShellMat);
    bulb.position.set(side * 0.06, 0.05, 0.42);
    bulb.castShadow = true;
    addToonOutline(bulb, 1.055);
    g.add(bulb);

    const upperPincer = new THREE.Mesh(pincerGeo, ridgeMat);
    upperPincer.rotation.x = Math.PI / 2 - 0.22;
    upperPincer.position.set(side * 0.04, 0.12, 0.67);
    g.add(upperPincer);

    const lowerPincer = new THREE.Mesh(pincerGeo, shellBellyMat);
    lowerPincer.rotation.x = Math.PI / 2 + 0.25;
    lowerPincer.position.set(side * 0.04, -0.02, 0.65);
    g.add(lowerPincer);

    // Arm + pincers are detail; the claw bulb itself stays at all distances.
    this.detailParts.push(arm, upperPincer, lowerPincer);
    return g;
  }


  /**
   * Shell color + hat from unlocks; King/golden gold overrides both.
   * THE DEVIL overrides everything: black-red shell, horns, wings, tail.
   */
  public setCosmetics(
    shellIdx: number,
    hatIdx: number,
    isKing: boolean,
    isGolden: boolean,
    isDevil = false,
    konamiShades = false,
    isCoffee = false
  ): void {
    this.isGolden = isGolden;
    this.isDevil = isDevil;
    this.konamiShades = konamiShades;
    this.isCoffee = isCoffee;
    const key = `${shellIdx}|${hatIdx}|${isKing ? 1 : 0}|${isGolden ? 1 : 0}|${isDevil ? 1 : 0}|${konamiShades ? 1 : 0}|${isCoffee ? 1 : 0}`;
    if (key === this.cosmeticsKey) return;
    this.cosmeticsKey = key;
    const gold = !isDevil && (isKing || isGolden);
    const color = isDevil
      ? 0x4a0d16
      : isCoffee
        ? 0x8a6a58 // washed-out monday shell
        : gold
        ? 0xffc93c
        : SHELL_COLORS[Math.max(0, Math.min(SHELL_COLORS.length - 1, shellIdx))].color;
    this.ownShellMat.color.setHex(color);
    this.ownShellMat.emissive.setHex(isDevil ? 0x7a0a14 : gold ? 0x6b4a08 : 0x000000);
    this.ownShellMat.emissiveIntensity = isDevil ? 0.85 : gold ? 0.55 : 0;
    this.ownShellMat.metalness = gold ? 0.55 : 0.1;
    if (this.devilGroup) {
      this.bodyPivot.remove(this.devilGroup);
      this.devilGroup = null;
    }
    if (isDevil) {
      this.devilGroup = buildDevilGear();
      this.bodyPivot.add(this.devilGroup);
    }
    if (this.shadesGroup) {
      this.bodyPivot.remove(this.shadesGroup);
      this.shadesGroup = null;
    }
    if (konamiShades) {
      this.shadesGroup = buildPixelShades();
      this.bodyPivot.add(this.shadesGroup);
    }
    if (this.coffeeGroup) {
      this.bodyPivot.remove(this.coffeeGroup);
      this.coffeeGroup = null;
    }
    if (this.coffeeCup) {
      this.rightClaw.remove(this.coffeeCup);
      this.coffeeCup = null;
    }
    if (isCoffee) {
      const gear = buildCoffeeGear();
      this.coffeeGroup = gear.group;
      this.bodyPivot.add(this.coffeeGroup);
      this.coffeeCup = gear.cup;
      this.coffeeCup.position.set(0.1, 0.42, 0.55);
      this.rightClaw.add(this.coffeeCup);
    }

    if (this.hatGroup) {
      this.bodyPivot.remove(this.hatGroup);
      this.hatGroup = null;
    }
    if (this.crownGroup) {
      this.bodyPivot.remove(this.crownGroup);
      this.crownGroup = null;
    }
    if (isKing && !isDevil) {
      this.crownGroup = buildCrown();
      this.crownGroup.position.set(0, 0.62, 0.08);
      this.crownGroup.rotation.x = -0.1;
      this.bodyPivot.add(this.crownGroup);
    } else if (!isGolden && !isDevil && hatIdx > 0) {
      this.hatGroup = buildHat(hatIdx);
      if (this.hatGroup) {
        if (hatIdx !== 2) this.hatGroup.position.set(0, 0.52, 0.05);
        this.bodyPivot.add(this.hatGroup);
      }
    }
  }

  /**
   * Assassin camouflage: predator-style translucency. Materials are
   * swapped for per-crab transparent clones while active (shared
   * materials must never fade for everyone). Still = near-invisible,
   * moving = visible shimmer/disturbance. Local player stays readable.
   */
  private updateCamo(time: number, isLocalPlayer: boolean): void {
    if (this.camo && !this.camoApplied) {
      this.camoApplied = true;
      this.bodyPivot.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const orig = mesh.material as THREE.Material;
        if (Array.isArray(orig)) return;
        const clone = orig.clone() as THREE.MeshStandardMaterial;
        clone.transparent = true;
        clone.depthWrite = false;
        mesh.material = clone;
        this.camoMats.push({ mesh, orig, clone });
      });
    } else if (!this.camo && this.camoApplied) {
      this.camoApplied = false;
      for (const e of this.camoMats) {
        e.mesh.material = e.orig;
        e.clone.dispose();
      }
      this.camoMats = [];
    }
    if (this.camoApplied) {
      const moving = Math.min(1, this.smoothSpeed / 3.2);
      const shimmer = 0.5 + 0.5 * Math.sin(time * 9 + this.animPhase);
      const opacity = isLocalPlayer
        ? 0.55
        : 0.14 + moving * 0.26 + shimmer * 0.05;
      for (const e of this.camoMats) {
        const m = e.clone as THREE.MeshStandardMaterial;
        m.opacity = opacity;
        if (m.emissive) m.emissive.setRGB(0.02, 0.1 * shimmer, 0.12 * shimmer);
      }
      if (!isLocalPlayer) {
        if (this.hpSprite) this.hpSprite.visible = false;
        if (this.chatSprite) this.chatSprite.visible = false;
        this.groundShadow.visible = false;
      }
    }
  }

  public setScale(scale: number): void {
    if (Math.abs(this.scale - scale) > 0.01) {
      this.scale = scale;
      this.root.scale.setScalar(scale);
    }
  }

  /**
   * Shows a clean floating HP bar above the crab whenever it has taken damage (hp < maxHp).
   */
  public setHealth(hp: number, maxHp: number, armor = 0): void {
    this.hp = hp;
    this.maxHp = maxHp;
    this.armor = armor;

    const showBar = (hp < maxHp || armor > 0) && hp > 0;
    if (!showBar) {
      if (this.hpSprite) {
        this.hpSprite.visible = false;
      }
      this.renderedHp = hp;
      this.renderedArmor = armor;
      return;
    }

    if (!this.hpSprite) {
      this.hpCanvas = document.createElement('canvas');
      this.hpCanvas.width = 160;
      this.hpCanvas.height = 28;
      this.hpTex = new THREE.CanvasTexture(this.hpCanvas);
      const mat = new THREE.SpriteMaterial({
        map: this.hpTex,
        transparent: true,
        depthWrite: false,
        depthTest: true,
      });
      this.hpSprite = new THREE.Sprite(mat);
      this.hpSprite.scale.set(1.55, 0.27, 1);
      this.hpSprite.position.set(0, 1.55, 0);
      this.hpSprite.renderOrder = 11; // Always renders cleanly over ocean!
      this.root.add(this.hpSprite);
    }

    this.hpSprite.visible = true;
    if ((this.renderedHp !== hp || this.renderedArmor !== armor) && this.hpCanvas && this.hpTex) {
      this.renderedHp = hp;
      this.renderedArmor = armor;
      const ctx = this.hpCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, 160, 28);

      const ratio = Math.max(0, Math.min(1, hp / maxHp));
      // Sleek dark track
      ctx.fillStyle = 'rgba(16, 12, 10, 0.85)';
      roundRect(ctx, 4, 4, 152, 20, 8);
      ctx.fill();

      // Dynamic health fill (emerald -> amber -> crimson)
      const fillColor = ratio > 0.6 ? '#4ce08a' : ratio > 0.34 ? '#f2b838' : '#eb3434';
      const fillW = Math.max(8, Math.round(144 * ratio));
      ctx.fillStyle = fillColor;
      roundRect(ctx, 8, 8, fillW, 12, 5);
      ctx.fill();
      // Armor segment: blue bar above HP (50 armor = half the track).
      if (armor > 0) {
        ctx.fillStyle = '#57b6ff';
        roundRect(ctx, 8, 5, Math.max(6, Math.round(144 * Math.min(1, armor / 50))), 4, 2);
        ctx.fill();
      }

      // Crisp subtle border
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 2;
      roundRect(ctx, 4, 4, 152, 20, 8);
      ctx.stroke();

      this.hpTex.needsUpdate = true;
    }
  }

  public setChatText(text?: string): void {
    const clean = text ?? '';
    if (clean === this.currentChatText) return;
    this.currentChatText = clean;

    if (!clean) {
      if (this.chatSprite) {
        this.root.remove(this.chatSprite);
        (this.chatSprite.material as THREE.SpriteMaterial).map?.dispose();
        this.chatSprite.material.dispose();
        this.chatSprite = null;
      }
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 460;
    canvas.height = 132;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 460, 132);
      ctx.font = 'bold 25px "Nunito", "Trebuchet MS", sans-serif';
      const lines = wrapText(ctx, clean, 404).slice(0, 2);
      const boxH = lines.length === 1 ? 64 : 94;
      const topY = lines.length === 1 ? 32 : 10;

      ctx.fillStyle = 'rgba(25, 22, 20, 0.88)';
      ctx.strokeStyle = 'rgba(246, 228, 196, 0.72)';
      ctx.lineWidth = 4;
      roundRect(ctx, 14, topY, 432, boxH, 20);
      ctx.fill();
      ctx.stroke();

      const botY = topY + boxH;
      ctx.beginPath();
      ctx.moveTo(216, botY - 1);
      ctx.lineTo(230, botY + 18);
      ctx.lineTo(244, botY - 1);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#faf5ea';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (lines.length === 1) {
        ctx.fillText(lines[0], 230, topY + boxH / 2);
      } else {
        ctx.fillText(lines[0], 230, topY + 31);
        ctx.fillText(lines[1], 230, topY + 64);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    // CRITICAL FIX: depthWrite: false + renderOrder: 10 prevents ocean transparency overlay artifact!
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });

    if (this.chatSprite) {
      (this.chatSprite.material as THREE.SpriteMaterial).map?.dispose();
      this.chatSprite.material.dispose();
      this.chatSprite.material = mat;
    } else {
      this.chatSprite = new THREE.Sprite(mat);
      this.chatSprite.scale.set(3.75, 1.08, 1);
      this.chatSprite.position.set(0, 2.15, 0);
      this.chatSprite.renderOrder = 10;
      this.root.add(this.chatSprite);
    }
  }

  public triggerSlash(): void {
    this.slashAnim = 1.0;
  }

  public triggerRecoil(): void {
    this.recoilAnim = 1.0;
  }

  public triggerHitFlinch(): void {
    this.hitFlinch = 1.0;
  }

  private landSquash = 0;
  /** Landing squash after a fall/knockback touchdown (strength 0..1). */
  public triggerLandSquash(strength = 1): void {
    this.landSquash = Math.max(this.landSquash, Math.min(1, strength));
  }

  public update(dt: number, time: number, groundY: number, isLocalPlayer: boolean): void {
    if (!isLocalPlayer) {
      const lerpFactor = Math.min(1, dt * 13);
      this.root.position.x += (this.targetX - this.root.position.x) * lerpFactor;
      this.root.position.y += (this.targetY - this.root.position.y) * lerpFactor;
      this.root.position.z += (this.targetZ - this.root.position.z) * lerpFactor;

      let diff = this.targetRotY - this.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.root.rotation.y += diff * Math.min(1, dt * 14);
    }

    // Compute true world movement speed so player & NPC legs ALWAYS scuttle visibly when moving!
    if (this.hasPrevPos && dt > 0.0001) {
      const moved = Math.hypot(
        this.root.position.x - this.prevPosX,
        this.root.position.z - this.prevPosZ
      );
      const instSpeed = moved / dt;
      this.smoothSpeed += (instSpeed - this.smoothSpeed) * Math.min(1, dt * 15);
    }
    this.prevPosX = this.root.position.x;
    this.prevPosZ = this.root.position.z;
    this.hasPrevPos = true;

    const isActuallyMoving =
      this.smoothSpeed > 0.35 ||
      this.state === 'walk' ||
      this.state === 'wade' ||
      this.state === 'panic';

    // Ground shadow
    const heightAboveGround = Math.max(0, this.root.position.y - groundY);
    this.groundShadow.position.y = -heightAboveGround / this.scale + 0.04;
    const shadowScale = Math.max(0.45, 1 - heightAboveGround * 0.16);
    this.groundShadow.scale.setScalar(shadowScale);

    // Smoothly dive underground into sand when burrowed, and burst back up when surfacing!
    const targetBurrow = this.state === 'burrowed' ? 1 : 0;
    this.burrowDepth += (targetBurrow - this.burrowDepth) * Math.min(1, dt * 11);

    // Weapon & bury visuals (hidden when underground)
    const isBurying = this.state === 'bury_gun';
    const fullyUnderground = this.burrowDepth > 0.72;
    this.pistolInClaw.visible = this.weapon === 'pistol' && !isBurying && !fullyUnderground;
    this.sniperInClaw.visible = this.weapon === 'sniper' && !isBurying && !fullyUnderground;
    this.m16InClaw.visible = this.weapon === 'm16' && !isBurying && !fullyUnderground;
    this.silencedInClaw.visible = this.weapon === 'silenced' && !isBurying && !fullyUnderground;
    this.shotgunInClaw.visible = this.weapon === 'shotgun' && !isBurying && !fullyUnderground;
    this.tankPlates.visible = this.crabClass === 'tank' && !fullyUnderground;
    this.updateCamo(time, isLocalPlayer);
    this.knifeInClaw.visible = (this.weapon === 'knife' || this.slashAnim > 0.05) && !fullyUnderground;
    this.cigaretteInClaw.visible =
      (this.state === 'smoking' || this.smokeBuffed) && !fullyUnderground;
    this.coconutInClaw.visible = this.coconutCooking && !fullyUnderground;
    if (this.coconutCooking) {
      // Nervous wobble as the fuse burns.
      this.coconutInClaw.rotation.z = Math.sin(time * 26) * 0.08;
      this.coconutInClaw.position.y = 0.34 + Math.sin(time * 18) * 0.02;
    }

    const showChute = this.parachuting || this.state === 'parachuting';
    this.parachute.visible = showChute;
    if (showChute) {
      // Gentle pendulum sway + canopy breathing while descending.
      this.parachute.rotation.z = Math.sin(time * 1.7 + this.animPhase) * 0.09;
      this.parachute.rotation.x = Math.cos(time * 1.35 + this.animPhase) * 0.06;
      const breathe = 1 + Math.sin(time * 2.6) * 0.03;
      this.parachute.scale.set(breathe, 1, breathe);
    }
    this.burrowMound.visible = this.burrowDepth > 0.04;
    if (this.burrowMound.visible) {
      const rumble = Math.sin(time * 16) * 0.03 * this.burrowDepth;
      this.burrowMound.scale.set(
        0.5 + this.burrowDepth * 0.6 + rumble,
        0.15 + this.burrowDepth * 0.95,
        0.5 + this.burrowDepth * 0.6 - rumble
      );
    }

    this.droppedPistol.visible = isBurying && this.weapon !== 'shotgun' && this.weapon !== 'sniper' && this.weapon !== 'm16';
    if (isBurying && (this.weapon === 'sniper' || this.weapon === 'm16')) this.droppedShotgun.visible = true;
    this.droppedShotgun.visible = isBurying && this.weapon === 'shotgun';
    this.buryMound.visible = isBurying;
    if (isBurying) {
      const p = Math.max(0.05, this.buryProgress);
      this.buryMound.scale.set(0.55 + p * 0.72, 0.18 + p * 1.15, 0.55 + p * 0.72);
      this.droppedPistol.position.y = 0.14 - p * 0.13;
      this.droppedShotgun.position.y = 0.16 - p * 0.14;
    }

    if (this.lodFar) {
      // Far LOD: position lerp + weapon/burrow/chat above already ran; skip
      // body/leg/claw animation math (invisible at this distance anyway).
      // Crab Rave bounce stays: a beach of hopping crabs reads at range.
      this.bodyPivot.position.y =
        0.52 - this.burrowDepth * 1.28 +
        (this.state === 'dance' ? Math.abs(Math.sin(time * 9 + this.animPhase)) * 0.22 : 0);
      this.groundShadow.visible = this.burrowDepth < 0.65;
      if (this.chatSprite) {
        const baseH = this.hpSprite && this.hpSprite.visible ? 2.42 : 2.12;
        this.chatSprite.position.y = baseH;
      }
      return;
    }

    // Advance leg scuttle clock proportional to real speed (extra frantic when panicking!)
    const scuttleRate =
      this.state === 'panic'
        ? 30
        : isActuallyMoving
        ? Math.max(12, Math.min(26, this.smoothSpeed * 4.2))
        : 3.2;
    this.animPhase += dt * scuttleRate;

    this.bodyPivot.position.y = 0.52;
    this.bodyPivot.rotation.set(0, 0, 0);
    this.bodyPivot.scale.set(1, 1, 1);
    this.leftClaw.rotation.set(0, 0, 0);
    this.rightClaw.rotation.set(0, 0, 0);

    if (this.state === 'roll') {
      this.rollAngle += dt * 18.5;
      this.bodyPivot.rotation.x = this.rollAngle;
      this.bodyPivot.position.y = 0.58;
      this.bodyPivot.scale.set(0.95, 1.05, 0.95);
    } else {
      this.rollAngle = 0;

      if (this.state === 'parachuting') {
        // Claws up gripping the strings, legs dangling, slight sway.
        this.bodyPivot.position.y = 0.56;
        this.bodyPivot.rotation.z = Math.sin(time * 1.7 + this.animPhase) * 0.1;
        this.leftClaw.rotation.x = -1.5;
        this.leftClaw.rotation.z = -0.5;
        this.rightClaw.rotation.x = -1.5;
        this.rightClaw.rotation.z = 0.5;
      } else if (this.state === 'jump') {
        this.bodyPivot.scale.set(0.94, 1.12, 0.94);
        this.leftClaw.rotation.x = -0.45;
        this.rightClaw.rotation.x = -0.45;
      } else if (this.state === 'bury_gun' || this.state === 'loot_box') {
        const scoop = Math.sin(time * 22);
        this.bodyPivot.position.y = 0.39;
        this.bodyPivot.rotation.x = 0.3;
        this.leftClaw.rotation.x = 0.42 + scoop * 0.52;
        this.leftClaw.rotation.y = 0.35;
        this.rightClaw.rotation.x = 0.42 - scoop * 0.52;
        this.rightClaw.rotation.y = -0.35;
      } else if (this.state === 'smoking') {
        // Easter egg: left claw raises the cigarette to the mouth in a slow
        // puff cycle, body leans back, slight contented sway.
        const puff = 0.5 + 0.5 * Math.sin(time * 2.1 + this.animPhase * 0.1);
        const lift = puff * puff * (3 - 2 * puff); // smoothstep the raise
        this.bodyPivot.position.y = 0.5 + lift * 0.05;
        this.bodyPivot.rotation.x = -0.1 - lift * 0.14; // lean back on the drag
        this.bodyPivot.rotation.z = Math.sin(time * 1.4) * 0.045;
        this.leftClaw.rotation.x = -0.3 - lift * 0.78; // claw up to mouth
        this.leftClaw.rotation.y = 0.3 + lift * 0.62; // swing in toward center
        this.rightClaw.rotation.x = 0.12;
        this.rightClaw.rotation.y = -0.18;
      } else if (this.state === 'cover') {
        // Low tactical crouch behind rocks or inside tropical cover plants!
        this.bodyPivot.position.y = 0.27 + (isActuallyMoving ? Math.abs(Math.sin(this.animPhase)) * 0.035 : 0);
        this.bodyPivot.scale.set(1.06, 0.74, 1.06);
        this.bodyPivot.rotation.x = 0.14;
        this.leftClaw.rotation.x = 0.28;
        this.leftClaw.rotation.y = 0.36;
        this.rightClaw.rotation.x = 0.28;
        this.rightClaw.rotation.y = -0.36;
      } else if (this.state === 'dig') {
        const scoop = Math.sin(time * 16 + this.animPhase * 0.1);
        this.bodyPivot.position.y = 0.28 + Math.abs(scoop) * 0.06;
        this.bodyPivot.rotation.x = 0.28;
        this.leftClaw.rotation.x = 0.4 + scoop * 0.45;
        this.rightClaw.rotation.x = 0.4 - scoop * 0.45;
      } else if (this.state === 'panic') {
        // Pure terror! Flailing claws high overhead while sprinting wildly!
        const flail = Math.sin(time * 26 + this.animPhase * 0.15);
        this.bodyPivot.position.y = 0.56 + Math.abs(Math.sin(this.animPhase)) * 0.13;
        this.bodyPivot.rotation.z = Math.sin(this.animPhase) * 0.18;
        this.bodyPivot.rotation.x = -0.14;
        this.leftClaw.rotation.x = -1.15 + flail * 0.45;
        this.leftClaw.rotation.z = -0.35 + flail * 0.25;
        this.rightClaw.rotation.x = -1.15 - flail * 0.45;
        this.rightClaw.rotation.z = 0.35 - flail * 0.25;
      } else if (this.state === 'dance') {
        // Crab Rave: synchronized bounce, claws up alternating, sway.
        // animPhase is per-crab; use wall time so the beach syncs.
        const beat = time * 9;
        this.bodyPivot.position.y = 0.52 + Math.abs(Math.sin(beat)) * 0.26;
        this.bodyPivot.rotation.z = Math.sin(beat) * 0.22;
        this.bodyPivot.rotation.x = -0.12;
        this.leftClaw.rotation.x = -1.5 + Math.sin(beat * 2) * 0.4;
        this.rightClaw.rotation.x = -1.5 - Math.sin(beat * 2) * 0.4;
        this.leftClaw.rotation.z = -0.4;
        this.rightClaw.rotation.z = 0.4;
      } else if (this.state === 'salute') {
        // Press F: right claw to the eyestalk, solemn bow.
        this.bodyPivot.position.y = 0.5;
        this.bodyPivot.rotation.x = 0.22;
        this.rightClaw.rotation.x = -1.35;
        this.rightClaw.rotation.y = -0.55;
        this.leftClaw.rotation.x = 0.15;
      } else if (this.state === 'sit') {
        // Golden throne: seated low, claws resting, regal sway.
        this.bodyPivot.position.y = 0.34;
        this.bodyPivot.rotation.x = -0.08;
        this.bodyPivot.rotation.z = Math.sin(time * 1.6) * 0.04;
        this.leftClaw.rotation.x = 0.55;
        this.rightClaw.rotation.x = 0.55;
      } else if (this.state === 'talk') {
        const wave = Math.sin(time * 11 + this.animPhase * 0.2);
        this.bodyPivot.position.y = 0.52 + Math.abs(wave) * 0.05;
        this.leftClaw.rotation.x = -0.52 + wave * 0.32;
        this.rightClaw.rotation.x = -0.52 - wave * 0.32;
      } else if (isActuallyMoving) {
        // Energetic crab scuttle bounce & sway
        this.bodyPivot.position.y = 0.52 + Math.abs(Math.sin(this.animPhase)) * 0.075;
        this.bodyPivot.rotation.z = Math.sin(this.animPhase) * 0.085;
        this.leftClaw.rotation.x = Math.sin(this.animPhase) * 0.18;
        this.rightClaw.rotation.x = -Math.sin(this.animPhase) * 0.18;
      } else {
        this.bodyPivot.position.y = 0.52 + Math.sin(time * 2.6 + this.animPhase * 0.1) * 0.03;
      }
    }

    // Sink body cleanly underground when burrowed!
    if (this.burrowDepth > 0.01) {
      this.bodyPivot.position.y -= this.burrowDepth * 1.28;
      this.bodyPivot.rotation.x += this.burrowDepth * 0.35;
      this.groundShadow.visible = this.burrowDepth < 0.65;
    } else {
      this.groundShadow.visible = true;
    }

    // Hit flinch wobble when damaged (violent snap + squash)
    if (this.hitFlinch > 0) {
      this.hitFlinch = Math.max(0, this.hitFlinch - dt * 4.2);
      this.bodyPivot.rotation.z += Math.sin(this.hitFlinch * Math.PI * 3) * 0.5 * this.hitFlinch;
      this.bodyPivot.rotation.x -= this.hitFlinch * 0.22;
      this.bodyPivot.position.y += this.hitFlinch * 0.07;
      this.bodyPivot.scale.multiplyScalar(1 + this.hitFlinch * 0.14);
    }

    // Landing squash: pancake briefly, spring back.
    if (this.landSquash > 0) {
      this.landSquash = Math.max(0, this.landSquash - dt * 5.5);
      const sq = Math.sin(this.landSquash * Math.PI) * 0.3;
      this.bodyPivot.scale.y *= 1 - sq;
      this.bodyPivot.scale.x *= 1 + sq * 0.7;
      this.bodyPivot.scale.z *= 1 + sq * 0.7;
    }

    // Firearm draw + punchy recoil kick
    if (this.recoilAnim > 0) {
      this.recoilAnim = Math.max(0, this.recoilAnim - dt * 4.5);
    }
    if (this.pistolInClaw.visible || this.shotgunInClaw.visible) {
      const heavy = this.shotgunInClaw.visible ? 1.35 : 1.0;
      const kick = Math.sin(this.recoilAnim * Math.PI * 0.85) * heavy;
      this.rightClaw.rotation.x = -0.25 - kick * 0.92;
      this.rightClaw.rotation.y = -0.15 + kick * 0.14;
      this.bodyPivot.rotation.x -= kick * 0.28;
      this.bodyPivot.position.z = -kick * 0.16;
    } else {
      this.bodyPivot.position.z = 0;
    }

    // Knife slash swing
    if (this.slashAnim > 0) {
      this.slashAnim = Math.max(0, this.slashAnim - dt * 3.4);
      const swing = Math.sin(this.slashAnim * Math.PI);
      this.rightClaw.rotation.y = -0.7 + swing * 1.55;
      this.rightClaw.rotation.x = -0.35 * swing;
    }

    // Multi-axis articulated leg scuttling (clearly visible from behind AND sides!)
    const stepAmp = isActuallyMoving && this.state !== 'roll' && this.state !== 'jump' && this.state !== 'parachuting' ? 1.0 : 0.08;
    const isAirborne = this.state === 'jump' || this.state === 'parachuting';
    for (let i = 0; i < 3; i++) {
      const phaseL = this.animPhase + i * 2.1;
      const phaseR = this.animPhase + i * 2.1 + Math.PI;

      const liftL = Math.max(0, Math.sin(phaseL)) * 0.58 * stepAmp;
      const strideL = Math.cos(phaseL) * 0.45 * stepAmp;
      const liftR = Math.max(0, Math.sin(phaseR)) * 0.58 * stepAmp;
      const strideR = Math.cos(phaseR) * 0.45 * stepAmp;

      // Hip lifts leg up/down (rotation.z) AND sweeps forward/back (rotation.y)!
      this.leftLegs[i].hip.rotation.z = isAirborne ? 0.35 : -liftL;
      this.leftLegs[i].hip.rotation.y = strideL;
      this.leftLegs[i].knee.rotation.z = isAirborne ? 0.25 : liftL * 0.6;

      this.rightLegs[i].hip.rotation.z = isAirborne ? -0.35 : liftR;
      this.rightLegs[i].hip.rotation.y = -strideR;
      this.rightLegs[i].knee.rotation.z = isAirborne ? -0.25 : -liftR * 0.6;
    }

    // Wading bob: in shallow water the body rides the swell and rocks
    // gently; deeper = stronger. Purely visual, root stays server-true.
    if (groundY < 0 && this.state !== 'burrowed' && this.state !== 'roll') {
      const depth = Math.min(1, -groundY / 0.72);
      const phase = time * 2.3 + this.root.position.x * 0.35 + this.root.position.z * 0.28;
      this.bodyPivot.position.y += Math.sin(phase) * 0.055 * depth + depth * 0.05;
      this.bodyPivot.rotation.z += Math.sin(phase * 0.8) * 0.05 * depth;
      this.bodyPivot.rotation.x += Math.cos(phase * 0.66) * 0.035 * depth;
    }

    // Raise chat bubble above HP bar if both are visible
    if (this.chatSprite) {
      const baseH = this.hpSprite && this.hpSprite.visible ? 2.42 : 2.12;
      this.chatSprite.position.y = baseH + Math.sin(time * 3.4) * 0.06;
    }
  }

  public dispose(): void {
    if (this.chatSprite) {
      (this.chatSprite.material as THREE.SpriteMaterial).map?.dispose();
      this.chatSprite.material.dispose();
    }
    if (this.hpSprite) {
      this.hpTex?.dispose();
      this.hpSprite.material.dispose();
    }
    this.ownShellMat.dispose();
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
