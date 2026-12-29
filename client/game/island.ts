import * as THREE from 'three';
import {
  getTerrainHeight,
  getTerrainNormal,
  getWorldLayout,
  VOLCANO_ISLAND,
  type BeachProp,
  type BushProp,
  type PalmTreeProp,
  type RockProp,
  type SeaweedProp,
  type ShellProp,
  type ShipwreckPlacement,
  type StarfishProp,
} from '../../shared/worldData';
import {
  createStylizedMaterial,
  getBarkTexture,
  getGrassTexture,
  getLeafTexture,
  getRockTexture,
  getSandTexture,
  getWoodTexture,
} from './toonMaterials';

export interface IslandVisuals {
  group: THREE.Group;
  /** volcanoIntensity: 0 idle, 0..1 warning build-up, 1 erupting. */
  update: (time: number, playerX?: number, playerZ?: number, volcanoIntensity?: number) => void;
}

export function createIslandVisuals(): IslandVisuals {
  const group = new THREE.Group();
  const layout = getWorldLayout();
  const animatedPalms: Array<{ crown: THREE.Group; phase: number }> = [];
  const animatedBushes: Array<{
    group: THREE.Group;
    x: number;
    z: number;
    radius: number;
    phase: number;
  }> = [];
  let flagMesh: THREE.Mesh | null = null;
  let flagBasePos: Float32Array | null = null;

  // 1. Expanded Sculpted Coastal Island Terrain with Wet-Tide Sheen, Caustics & Sand Sparkle Shader
  const terrain = buildTerrainMesh();
  group.add(terrain.mesh);

  // 2. Palm Trees (26 across expanded dunes)
  for (let i = 0; i < layout.palms.length; i++) {
    const { tree, crown } = buildPalmTree(layout.palms[i]);
    group.add(tree);
    animatedPalms.push({ crown, phase: i * 1.37 });
  }

  // 3. Weathered Beached Pirate Shipwreck
  const wreck = buildShipwreck(layout.shipwreck);
  group.add(wreck.group);
  flagMesh = wreck.flag;
  flagBasePos = wreck.flagBasePositions;

  // 4. Faceted Basalt Coastal Boulders
  for (const r of layout.rocks) {
    group.add(buildRock(r));
  }

  // 5. Lush Tropical Cover Bushes & Ferns (crabs can duck behind & hide inside!)
  for (let i = 0; i < layout.bushes.length; i++) {
    const b = layout.bushes[i];
    const bushGroup = buildCoverBush(b);
    group.add(bushGroup);
    animatedBushes.push({ group: bushGroup, x: b.x, z: b.z, radius: b.radius, phase: i * 1.9 });
  }

  // 5b. Washed-up Coastal Seaweed clumps (edible crab stamina snacks!)
  for (const sw of layout.seaweed) {
    group.add(buildSeaweed(sw));
  }

  // 6. Coastal Starfish
  for (const sf of layout.starfish) {
    group.add(buildStarfish(sf));
  }

  // 7. Seashells
  for (const sh of layout.shells) {
    group.add(buildShell(sh));
  }

  // 8. Shipwreck & Beach Props
  for (const p of layout.props) {
    group.add(buildBeachProp(p));
  }

  // 9. Volcano island offshore (eruption event set dressing)
  const volcano = buildVolcanoIsland();
  group.add(volcano.group);

  const update = (time: number, playerX?: number, playerZ?: number, volcanoIntensity = 0) => {
    volcano.update(time, volcanoIntensity);
    terrain.uniforms.uTime.value = time;
    for (const p of animatedPalms) {
      p.crown.rotation.z = Math.sin(time * 1.25 + p.phase) * 0.06;
      p.crown.rotation.x = Math.cos(time * 0.95 + p.phase) * 0.045;
    }

    // Gentle wind sway + extra leaf rustling when a crab ducks into cover inside a plant!
    for (const b of animatedBushes) {
      let rustle = 0.035;
      if (playerX !== undefined && playerZ !== undefined) {
        const d = Math.hypot(playerX - b.x, playerZ - b.z);
        if (d < b.radius + 0.65) {
          rustle = 0.14;
        }
      }
      b.group.rotation.z = Math.sin(time * (rustle > 0.08 ? 11 : 1.7) + b.phase) * rustle;
      b.group.rotation.x = Math.cos(time * (rustle > 0.08 ? 9 : 1.4) + b.phase) * rustle * 0.8;
    }

    if (flagMesh && flagBasePos) {
      const posAttr = flagMesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const bx = flagBasePos[i * 3];
        const by = flagBasePos[i * 3 + 1];
        const bz = flagBasePos[i * 3 + 2];
        const waveFactor = Math.max(0, bx / 3.4);
        const ripple =
          Math.sin(time * 5.0 - bx * 2.1) * 0.28 * waveFactor +
          Math.cos(time * 3.2 + by * 1.5) * 0.1 * waveFactor;
        posAttr.setXYZ(i, bx, by + ripple * 0.2, bz + ripple);
      }
      posAttr.needsUpdate = true;
      flagMesh.geometry.computeVertexNormals();
    }
  };

  return { group, update };
}

function buildTerrainMesh(): { mesh: THREE.Mesh; uniforms: { uTime: { value: number } } } {
  const size = 260;
  const segs = 160;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const cDeepSand = new THREE.Color(0x7c684b);
  const cWetSand = new THREE.Color(0xb89668);
  const cBrightSand = new THREE.Color(0xdfc395);
  const cDrySand = new THREE.Color(0xebd4aa);
  const cGrass = new THREE.Color(0x5a7f45);
  const cLushGrass = new THREE.Color(0x3f6336);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    if (y < -0.5) {
      tmp.copy(cDeepSand);
    } else if (y < 0.5) {
      tmp.copy(cWetSand).lerp(cBrightSand, (y + 0.5) / 1.0);
    } else if (y < 2.95) {
      const t = (y - 0.5) / 2.45;
      tmp.copy(cBrightSand).lerp(cDrySand, t);
    } else if (y < 3.65) {
      const t = (y - 2.95) / 0.7;
      tmp.copy(cDrySand).lerp(cGrass, t);
    } else {
      const t = Math.min(1, (y - 3.65) / 1.6);
      tmp.copy(cGrass).lerp(cLushGrass, t);
    }

    // Patchiness so large sand/grass fields never read as flat color:
    // low-frequency mottling + fine grain jitter, deterministic per vertex.
    const patch =
      Math.sin(x * 0.16 + Math.sin(z * 0.11) * 2.4) * Math.cos(z * 0.13 + Math.sin(x * 0.09) * 2.1);
    const grain = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    const shade = 0.94 + patch * 0.055 + (grain - Math.floor(grain) - 0.5) * 0.045;
    colors[i * 3] = tmp.r * shade;
    colors[i * 3 + 1] = tmp.g * shade;
    colors[i * 3 + 2] = tmp.b * shade;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const sandTex = getSandTexture();
  const grassTex = getGrassTexture();
  const terrainUniforms = { uTime: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: sandTex,
    bumpMap: sandTex,
    bumpScale: 0.09,
    roughness: 0.9,
    metalness: 0.02,
  });

  // Custom shader injection: wet shoreline reflection, sunlit sand sparkles, and shallow underwater caustics!
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = terrainUniforms.uTime;
    shader.uniforms.uGrassTex = { value: grassTex };
    shader.vertexShader =
      `varying vec3 vTerrainWorldPos;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
          #include <worldpos_vertex>
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );
    shader.fragmentShader =
      `uniform float uTime;\nuniform sampler2D uGrassTex;\nvarying vec3 vTerrainWorldPos;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
          #include <map_fragment>
          // Blend real grass texture over the sand map above the dune line,
          // sampled in world space (two scales) so tiling is not obvious.
          float grassMask = smoothstep(2.85, 3.7, vTerrainWorldPos.y);
          if (grassMask > 0.001) {
            vec3 g1 = texture2D(uGrassTex, vTerrainWorldPos.xz * 0.16).rgb;
            vec3 g2 = texture2D(uGrassTex, vTerrainWorldPos.xz * 0.045 + 0.37).rgb;
            vec3 grassCol = mix(g1, g2, 0.45) * 1.55;
            diffuseColor.rgb = mix(diffuseColor.rgb, grassCol, grassMask);
          }
        `
      ).replace(
        '#include <roughnessmap_fragment>',
        `
          #include <roughnessmap_fragment>
          // Damp glossy shoreline sand right where the waves lap!
          float wetBand = 1.0 - smoothstep(0.05, 0.75, vTerrainWorldPos.y);
          roughnessFactor = mix(roughnessFactor, 0.24, wetBand * 0.85);
        `
      ).replace(
        '#include <dithering_fragment>',
        `
          // Subtle sunlit quartz sand micro-sparkles on dry dunes
          float drySand = smoothstep(0.55, 1.2, vTerrainWorldPos.y) * (1.0 - smoothstep(2.6, 3.3, vTerrainWorldPos.y));
          float grain = fract(sin(dot(floor(vTerrainWorldPos.xz * 7.5), vec2(12.9898, 78.233))) * 43758.5453);
          float twinkle = smoothstep(0.965, 0.995, grain * (0.85 + 0.15 * sin(uTime * 3.0 + vTerrainWorldPos.x * 2.0)));
          gl_FragColor.rgb += vec3(1.0, 0.94, 0.78) * twinkle * drySand * 0.42;

          // Animated underwater caustics projected onto the submerged sandy shelf
          float underWater = 1.0 - smoothstep(-0.08, 0.22, vTerrainWorldPos.y);
          float ca1 = sin(vTerrainWorldPos.x * 1.4 + uTime * 1.9 + sin(vTerrainWorldPos.z * 1.1));
          float ca2 = cos(vTerrainWorldPos.z * 1.5 - uTime * 1.6 + cos(vTerrainWorldPos.x * 1.2));
          float caust = pow(max(0.0, ca1 * ca2), 2.5);
          gl_FragColor.rgb += vec3(0.32, 0.75, 0.7) * caust * underWater * 0.32;

          #include <dithering_fragment>
        `
      );
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return { mesh, uniforms: terrainUniforms };
}

const barkTex = getBarkTexture();
const trunkMat = createStylizedMaterial(0xa87f5c, {
  map: barkTex, bumpMap: barkTex, bumpScale: 0.6, roughness: 0.92,
});
const trunkRingMat = createStylizedMaterial(0x8a684a, {
  map: barkTex, bumpMap: barkTex, bumpScale: 0.6, roughness: 0.94,
});
const leafTex = getLeafTexture();
const frondMat = createStylizedMaterial(0x9fd08a, {
  map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.72,
});
const frondDarkMat = createStylizedMaterial(0x6fae62, {
  map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.76,
});
const coconutMat = createStylizedMaterial(0x52311b, { roughness: 0.85 });

function buildPalmTree(p: PalmTreeProp): { tree: THREE.Group; crown: THREE.Group } {
  const tree = new THREE.Group();
  tree.position.set(p.x, p.y - 0.25, p.z);
  tree.rotation.y = p.rotation;

  const segments = 7;
  const segH = p.height / segments;
  let curX = 0;
  let curY = 0;

  for (let i = 0; i < segments; i++) {
    const t = i / segments;
    const rBottom = 0.54 * (1 - t * 0.52);
    const rTop = 0.54 * (1 - (t + 1 / segments) * 0.52);
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBottom, segH * 1.12, 8),
      i % 2 === 0 ? trunkMat : trunkRingMat
    );
    const tilt = p.lean * (i + 0.5) * 0.32;
    seg.position.set(curX, curY + segH * 0.5, 0);
    seg.rotation.z = -tilt;
    seg.castShadow = true;
    seg.receiveShadow = true;
    tree.add(seg);

    curX += Math.sin(tilt) * segH;
    curY += Math.cos(tilt) * segH;
  }

  const crown = new THREE.Group();
  crown.position.set(curX, curY, 0);
  tree.add(crown);

  const frondGeo = createPalmFrondGeometry();
  for (let i = 0; i < p.fronds; i++) {
    const angle = (i / p.fronds) * Math.PI * 2 + (i % 2) * 0.15;
    const frond = new THREE.Mesh(frondGeo, i % 2 === 0 ? frondMat : frondDarkMat);
    frond.rotation.y = angle;
    frond.rotation.x = 0.12 + (i % 3) * 0.1;
    const sc = 0.94 + (i % 3) * 0.14;
    frond.scale.set(sc, sc, sc);
    frond.castShadow = true;
    crown.add(frond);
  }

  const cocoGeo = new THREE.SphereGeometry(0.3, 8, 7);
  for (let i = 0; i < p.coconuts; i++) {
    const a = (i / p.coconuts) * Math.PI * 2 + 0.4;
    const coco = new THREE.Mesh(cocoGeo, coconutMat);
    coco.position.set(Math.cos(a) * 0.44, -0.35, Math.sin(a) * 0.44);
    coco.scale.set(1, 1.15, 1);
    coco.castShadow = true;
    crown.add(coco);
  }

  return { tree, crown };
}

function createPalmFrondGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1.42, 4.5, 4, 8);
  geo.translate(0, 2.25, 0);
  geo.rotateX(Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, z / 4.5));
    const widthScale = Math.sin(Math.pow(t, 0.7) * Math.PI) * 1.16;
    const droop = Math.sin(t * Math.PI * 0.78) * 1.05 - t * t * 1.85;
    const vFold = -Math.abs(x) * 0.3;
    pos.setXYZ(i, x * widthScale, droop + vFold, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildShipwreck(placement: ShipwreckPlacement): {
  group: THREE.Group;
  flag: THREE.Mesh;
  flagBasePositions: Float32Array;
} {
  const ship = new THREE.Group();
  ship.position.set(placement.x, placement.y, placement.z);
  ship.rotation.set(0.14, placement.rotation, -0.22);

  const woodTex = getWoodTexture();
  const woodDark = createStylizedMaterial(0x4a3121, { map: woodTex, roughness: 0.9 });
  const woodMid = createStylizedMaterial(0x6b4730, { map: woodTex, roughness: 0.88 });
  const woodLight = createStylizedMaterial(0x8e6748, { map: woodTex, roughness: 0.86 });
  const trimBrass = createStylizedMaterial(0xc49539, { roughness: 0.45, metalness: 0.55 });
  const ironMat = createStylizedMaterial(0x2c3036, { roughness: 0.55, metalness: 0.65 });
  const sailMat = createStylizedMaterial(0xded2b8, { side: THREE.DoubleSide, roughness: 0.92 });
  const flagMat = createStylizedMaterial(0x8f2226, { side: THREE.DoubleSide, roughness: 0.88 });

  const hullGeo = new THREE.BoxGeometry(12.6, 3.2, 5.0, 6, 3, 2);
  const hp = hullGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < hp.count; i++) {
    let x = hp.getX(i);
    let y = hp.getY(i);
    let z = hp.getZ(i);
    const nx = x / 6.3;
    const ny = (y + 1.6) / 3.2;

    if (nx > 0.25) {
      const bowT = (nx - 0.25) / 0.75;
      z *= Math.max(0.08, 1 - bowT * bowT * 0.92);
      y += bowT * 0.95;
    } else if (nx < -0.5) {
      const sternT = (-nx - 0.5) / 0.5;
      z *= 1 - sternT * 0.25;
      y += sternT * 1.15;
    }
    z *= 0.62 + ny * 0.42;
    hp.setXYZ(i, x, y, z);
  }
  hullGeo.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeo, woodDark);
  hull.position.y = 0.8;
  hull.castShadow = true;
  hull.receiveShadow = true;
  ship.add(hull);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.35, 4.2), woodLight);
  deck.position.set(-0.3, 2.3, 0);
  deck.receiveShadow = true;
  ship.add(deck);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.5, 1.9, 3.9), woodMid);
  cabin.position.set(-4.2, 3.1, 0);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  ship.add(cabin);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.26, 4.95), trimBrass);
  trim.position.set(-0.5, 2.2, 0);
  ship.add(trim);

  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.25, 0.26), woodLight);
    const side = i % 2 === 0 ? 1 : -1;
    rib.position.set(-2.5 + i * 1.45, 2.8, side * 2.2);
    rib.rotation.x = side * 0.22;
    rib.rotation.z = ((i % 3) - 1) * 0.14;
    rib.castShadow = true;
    ship.add(rib);
  }

  const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 5.6, 8), woodMid);
  bowsprit.rotation.z = -Math.PI * 0.39;
  bowsprit.position.set(7.6, 3.25, 0);
  bowsprit.castShadow = true;
  ship.add(bowsprit);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 9.8, 8), woodMid);
  mast.position.set(0.4, 6.3, 0);
  mast.rotation.z = 0.08;
  mast.castShadow = true;
  ship.add(mast);

  const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 6.6, 8), woodMid);
  yard.rotation.x = Math.PI / 2;
  yard.rotation.z = 0.16;
  yard.position.set(0.2, 7.7, 0);
  yard.castShadow = true;
  ship.add(yard);

  const nest = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.62, 0.9, 8), woodDark);
  nest.position.set(0.05, 9.3, 0);
  nest.castShadow = true;
  ship.add(nest);

  const sailGeo = new THREE.PlaneGeometry(5.3, 3.3, 6, 4);
  const sp = sailGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const sx = sp.getX(i);
    const sy = sp.getY(i);
    const billow = Math.cos((sx / 2.65) * Math.PI * 0.5) * 0.78 * (1 - Math.abs(sy) / 2.3);
    sp.setZ(i, billow);
  }
  sailGeo.computeVertexNormals();
  const sail = new THREE.Mesh(sailGeo, sailMat);
  sail.position.set(0.55, 6.2, 0);
  sail.rotation.y = Math.PI / 2;
  sail.castShadow = true;
  ship.add(sail);

  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.09, 6, 12), woodLight);
  wheel.position.set(-2.3, 4.5, 0);
  wheel.rotation.y = Math.PI / 2;
  ship.add(wheel);

  for (const cx of [-0.8, 1.4]) {
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.35, 8), ironMat);
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(cx, 1.95, 2.4);
    ship.add(cannon);
  }

  const flagGeo = new THREE.PlaneGeometry(3.4, 1.45, 10, 4);
  flagGeo.translate(1.7, 0, 0);
  const flagBasePositions = new Float32Array(
    (flagGeo.attributes.position as THREE.BufferAttribute).array
  );
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.position.set(-0.08, 10.8, 0);
  flag.castShadow = true;
  ship.add(flag);

  return { group: ship, flag, flagBasePositions };
}

const rockTex = getRockTexture();
const rockMats = [
  createStylizedMaterial(0x9aa0a4, { map: rockTex, bumpMap: rockTex, bumpScale: 0.9, flatShading: true, roughness: 0.92 }),
  createStylizedMaterial(0x848c94, { map: rockTex, bumpMap: rockTex, bumpScale: 0.9, flatShading: true, roughness: 0.94 }),
  createStylizedMaterial(0xb0a48e, { map: rockTex, bumpMap: rockTex, bumpScale: 0.9, flatShading: true, roughness: 0.9 }),
];
const mossMat = createStylizedMaterial(0x4c6b3a, { flatShading: true, roughness: 0.9 });

const bushLeafLight = createStylizedMaterial(0xa8d492, {
  map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78,
});
const bushLeafMid = createStylizedMaterial(0x7fb56e, {
  map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82,
});
const bushLeafDark = createStylizedMaterial(0x55854c, {
  map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85,
});
const berryMat = createStylizedMaterial(0xc94234, { roughness: 0.55 });

let cachedFernLeafGeo: THREE.BufferGeometry | null = null;
function getFernLeafGeo(): THREE.BufferGeometry {
  if (cachedFernLeafGeo) return cachedFernLeafGeo;
  const geo = new THREE.PlaneGeometry(0.95, 2.25, 3, 6);
  geo.translate(0, 1.12, 0);
  geo.rotateX(Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, z / 2.25));
    const w = Math.sin(Math.pow(t, 0.65) * Math.PI) * 1.15;
    const arch = Math.sin(t * Math.PI * 0.82) * 0.95 - t * t * 0.55;
    pos.setXYZ(i, x * w, arch - Math.abs(x) * 0.2, z);
  }
  geo.computeVertexNormals();
  cachedFernLeafGeo = geo;
  return geo;
}

/**
 * Builds lush passable coastal fern/shrub clusters tall enough for crabs to crouch & take cover in!
 */
function buildCoverBush(b: BushProp): THREE.Group {
  const g = new THREE.Group();
  g.position.set(b.x, b.y - 0.06, b.z);
  g.rotation.y = b.rotation;
  const sc = b.radius / 1.75;

  const fernGeo = getFernLeafGeo();
  const leafCount = b.variant === 0 ? 11 : 9;
  for (let i = 0; i < leafCount; i++) {
    const a = (i / leafCount) * Math.PI * 2 + (i % 2) * 0.22;
    const mat = i % 3 === 0 ? bushLeafLight : i % 3 === 1 ? bushLeafMid : bushLeafDark;
    const leaf = new THREE.Mesh(fernGeo, mat);
    leaf.rotation.y = a;
    leaf.rotation.x = -0.18 - (i % 3) * 0.16;
    const lsc = sc * (0.88 + (i % 3) * 0.16);
    leaf.scale.set(lsc, lsc, lsc);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    g.add(leaf);
  }

  // Dense inner foliage puffs for variant 1 & 2 (coastal sea-grape shrub look)
  if (b.variant !== 0) {
    const puffGeo = new THREE.DodecahedronGeometry(0.68 * sc, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      const p = new THREE.Mesh(puffGeo, i % 2 === 0 ? bushLeafMid : bushLeafDark);
      p.position.set(Math.cos(a) * 0.45 * sc, 0.52 * sc, Math.sin(a) * 0.45 * sc);
      p.scale.set(1.1, 0.85, 1.1);
      p.castShadow = true;
      p.receiveShadow = true;
      g.add(p);
    }
    // Tiny coastal berries for rich natural detail
    const bGeo = new THREE.SphereGeometry(0.08 * sc, 6, 5);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.9;
      const berry = new THREE.Mesh(bGeo, berryMat);
      berry.position.set(Math.cos(a) * 0.72 * sc, 0.78 * sc, Math.sin(a) * 0.72 * sc);
      g.add(berry);
    }
  }

  return g;
}

function buildRock(r: RockProp): THREE.Group {
  const g = new THREE.Group();
  g.position.set(r.x, r.y, r.z);
  g.rotation.y = r.rotation;

  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mesh = new THREE.Mesh(geo, rockMats[r.variant % rockMats.length]);
  mesh.scale.set(r.scaleX, r.scaleY, r.scaleZ);
  mesh.position.y = r.scaleY * 0.42;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);

  if (r.scaleX > 2.3 && r.y > 0.7) {
    const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), mossMat);
    moss.scale.set(r.scaleX * 0.85, r.scaleY * 0.34, r.scaleZ * 0.85);
    moss.position.y = r.scaleY * 0.86;
    g.add(moss);
  }

  return g;
}

const seaweedMatA = createStylizedMaterial(0x2e5b34, { side: THREE.DoubleSide, roughness: 0.45 });
const seaweedMatB = createStylizedMaterial(0x456e35, { side: THREE.DoubleSide, roughness: 0.48 });

function buildSeaweed(sw: SeaweedProp): THREE.Group {
  const g = new THREE.Group();
  g.position.set(sw.x, sw.y + 0.04, sw.z);
  g.scale.setScalar(sw.scale);

  const n = getTerrainNormal(sw.x, sw.z);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(n.x, n.y, n.z)
  );
  g.quaternion.copy(q);
  g.rotateY(sw.rotation);

  // Tangled ribbons of glossy wet kelp/seaweed resting on the beach
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (i % 2) * 0.3;
    const ribbon = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 1.35 + (i % 3) * 0.35, 1, 4),
      i % 2 === 0 ? seaweedMatA : seaweedMatB
    );
    ribbon.rotation.x = -Math.PI / 2;
    ribbon.rotation.z = a;
    ribbon.position.set(Math.cos(a) * 0.25, 0.03 + (i % 3) * 0.015, Math.sin(a) * 0.25);
    ribbon.receiveShadow = true;
    g.add(ribbon);
  }
  return g;
}

const starfishColors = [0xc94a38, 0xd49635, 0x99496e, 0xd46b38];
const starfishMats = starfishColors.map((c) => createStylizedMaterial(c, { roughness: 0.82 }));
let cachedStarfishGeo: THREE.BufferGeometry | null = null;

function getStarfishGeo(): THREE.BufferGeometry {
  if (cachedStarfishGeo) return cachedStarfishGeo;
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const angle = (i / (points * 2)) * Math.PI * 2;
    const rad = i % 2 === 0 ? 1.0 : 0.38;
    const x = Math.cos(angle) * rad;
    const y = Math.sin(angle) * rad;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  cachedStarfishGeo = geo;
  return geo;
}

function buildStarfish(sf: StarfishProp): THREE.Mesh {
  const mesh = new THREE.Mesh(getStarfishGeo(), starfishMats[sf.colorIndex % starfishMats.length]);
  mesh.position.set(sf.x, sf.y + 0.03, sf.z);
  mesh.scale.setScalar(sf.scale);

  const n = getTerrainNormal(sf.x, sf.z);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(n.x, n.y, n.z)
  );
  mesh.quaternion.copy(q);
  mesh.rotateY(sf.rotation);
  mesh.receiveShadow = true;
  return mesh;
}

const shellMats = [
  createStylizedMaterial(0xeae0cf, { roughness: 0.65 }),
  createStylizedMaterial(0xdcb4b0, { roughness: 0.65 }),
  createStylizedMaterial(0xdcc396, { roughness: 0.65 }),
  createStylizedMaterial(0xbbaec9, { roughness: 0.65 }),
];
const spiralGeo = new THREE.ConeGeometry(0.32, 0.9, 7);
spiralGeo.rotateZ(Math.PI / 2);
const scallopGeo = new THREE.CylinderGeometry(0.45, 0.18, 0.16, 7, 1, false, 0, Math.PI);

function buildShell(sh: ShellProp): THREE.Mesh {
  const mat = shellMats[sh.colorIndex % shellMats.length];
  const mesh = new THREE.Mesh(sh.type === 'spiral' ? spiralGeo : scallopGeo, mat);
  mesh.position.set(sh.x, sh.y + 0.09 * sh.scale, sh.z);
  mesh.scale.setScalar(sh.scale);
  mesh.rotation.y = sh.rotation;
  mesh.receiveShadow = true;
  return mesh;
}

const barrelWood = createStylizedMaterial(0x6e4429, { map: getWoodTexture(), roughness: 0.88 });
const barrelBand = createStylizedMaterial(0x30343a, { roughness: 0.55, metalness: 0.6 });
const crateWood = createStylizedMaterial(0x8c633b, { map: getWoodTexture(), roughness: 0.88 });
const crateTrim = createStylizedMaterial(0x5e3e22, { roughness: 0.9 });
const driftMat = createStylizedMaterial(0x9a8874, { map: getWoodTexture(), roughness: 0.94 });
const anchorMat = createStylizedMaterial(0x3a3e44, { roughness: 0.65, metalness: 0.65 });
const chestWood = createStylizedMaterial(0x542e18, { map: getWoodTexture(), roughness: 0.85 });
const chestGold = createStylizedMaterial(0xd19f35, { roughness: 0.35, metalness: 0.7 });
const bottleMat = new THREE.MeshStandardMaterial({
  color: 0x3b9e8f,
  transparent: true,
  opacity: 0.75,
  roughness: 0.18,
  metalness: 0.1,
});
const grassMat = createStylizedMaterial(0xb9d69a, {
  map: getGrassTexture(), side: THREE.DoubleSide, roughness: 0.85,
});

function buildBeachProp(p: BeachProp): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, p.y, p.z);
  g.rotation.y = p.rotation;
  g.scale.setScalar(p.scale);

  switch (p.type) {
    case 'barrel': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 1.35, 10), barrelWood);
      body.position.y = 0.62;
      body.castShadow = true;
      body.receiveShadow = true;
      const band1 = new THREE.Mesh(new THREE.CylinderGeometry(0.59, 0.59, 0.12, 10), barrelBand);
      band1.position.y = 0.35;
      const band2 = band1.clone();
      band2.position.y = 0.92;
      g.add(body, band1, band2);
      g.rotation.z = 0.12;
      break;
    }

    case 'crate': {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.15, 1.25), crateWood);
      box.position.y = 0.52;
      box.castShadow = true;
      box.receiveShadow = true;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.31, 0.16, 1.31), crateTrim);
      frame.position.y = 1.02;
      const frame2 = frame.clone();
      frame2.position.y = 0.12;
      g.add(box, frame, frame2);
      break;
    }

    case 'driftwood': {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.32, 3.8, 7), driftMat);
      log.rotation.z = Math.PI / 2;
      log.position.y = 0.16;
      log.castShadow = true;
      log.receiveShadow = true;
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.2, 6), driftMat);
      branch.position.set(0.6, 0.38, 0.35);
      branch.rotation.set(0.5, 0.4, -0.8);
      g.add(log, branch);
      break;
    }

    case 'anchor': {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 2.4, 7), anchorMat);
      shaft.position.y = 1.1;
      const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.35, 7), anchorMat);
      cross.rotation.z = Math.PI / 2;
      cross.position.y = 1.85;
      const fluke = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.12, 6, 10, Math.PI),
        anchorMat
      );
      fluke.rotation.z = Math.PI;
      fluke.position.y = 0.65;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.06, 6, 10), anchorMat);
      ring.position.y = 2.38;
      g.add(shaft, cross, fluke, ring);
      g.rotation.x = 0.85;
      g.position.y -= 0.15;
      break;
    }

    case 'chest': {
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.9, 1.15), chestWood);
      base.position.y = 0.35;
      base.castShadow = true;
      const lid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.58, 1.7, 8, 1, false, 0, Math.PI),
        chestWood
      );
      lid.rotation.z = Math.PI / 2;
      lid.position.y = 0.8;
      lid.castShadow = true;
      const strap1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.96, 1.22), chestGold);
      strap1.position.set(-0.52, 0.36, 0);
      const strap2 = strap1.clone();
      strap2.position.x = 0.52;
      const lock = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.18), chestGold);
      lock.position.set(0, 0.68, 0.6);
      g.add(base, lid, strap1, strap2, lock);
      g.rotation.z = -0.14;
      break;
    }

    case 'bottle': {
      const bBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.52, 8), bottleMat);
      bBody.rotation.z = Math.PI / 2;
      bBody.position.y = 0.13;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.24, 7), bottleMat);
      neck.rotation.z = Math.PI / 2;
      neck.position.set(0.35, 0.13, 0);
      const note = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.07, 0.35, 6),
        createStylizedMaterial(0xe3d4b5)
      );
      note.rotation.z = Math.PI / 2;
      note.position.set(-0.02, 0.13, 0);
      g.add(bBody, neck, note);
      break;
    }

    case 'piling': {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 3.4, 8), barrelWood);
      post.position.y = 1.2;
      post.castShadow = true;
      g.add(post);
      g.rotation.z = 0.12;
      break;
    }

    case 'grassTuft': {
      const bladeGeo = new THREE.ConeGeometry(0.1, 0.95, 4);
      bladeGeo.translate(0, 0.47, 0);
      for (let i = 0; i < 9; i++) {
        const b = new THREE.Mesh(bladeGeo, grassMat);
        const a = (i / 9) * Math.PI * 2;
        b.rotation.y = a;
        b.rotation.z = 0.22 + (i % 2) * 0.18;
        b.position.set(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12);
        g.add(b);
      }
      break;
    }
  }

  return g;
}

// ---------------------------------------------------------------------------
// Volcano island: offshore cone with lava crater, idle smoke wisp, foam
// ring. Eruption intensity (0 idle, 0..1 warning, 1 erupting) drives crater
// glow, lava streams, smoke column and a permanent crater point light
// (always in the scene, so light count never changes).
// ---------------------------------------------------------------------------
function buildVolcanoIsland(): {
  group: THREE.Group;
  update: (time: number, intensity: number) => void;
} {
  const group = new THREE.Group();
  const { x: vx, z: vz, radius, height, craterY, craterRadius } = VOLCANO_ISLAND;
  group.position.set(vx, 0, vz);

  // Sandy base skirt fading into the sea.
  const baseGeo = new THREE.ConeGeometry(radius * 1.18, 7, 40, 3);
  const base = new THREE.Mesh(
    baseGeo,
    createStylizedMaterial(0xd9b878, { map: getSandTexture(), roughness: 0.95 })
  );
  base.position.y = -1.6;
  group.add(base);

  // Main cone: displaced vertices + vertex colors (green skirt, dark
  // basalt upper slopes, ash near the crater).
  const coneGeo = new THREE.ConeGeometry(radius, height, 56, 14, true);
  const pos = coneGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cGreen = new THREE.Color(0x4d7a3d);
  const cRock = new THREE.Color(0x55483f);
  const cAsh = new THREE.Color(0x2e2723);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const t = (py + height / 2) / height; // 0 base, 1 peak
    const angle = Math.atan2(pz, px);
    const ridge =
      Math.sin(angle * 7 + t * 4) * 0.9 +
      Math.sin(angle * 13 - t * 7) * 0.45 +
      Math.sin(angle * 3 + 1.2) * 1.1;
    const radial = Math.hypot(px, pz);
    if (radial > 0.01) {
      const push = 1 + (ridge * (1 - t * 0.6)) / Math.max(4, radial);
      pos.setX(i, px * push);
      pos.setZ(i, pz * push);
    }
    // Flatten the peak into a crater rim.
    if (t > 0.9) pos.setY(i, py - (t - 0.9) * height * 0.55);
    if (t < 0.34) tmp.copy(cGreen).lerp(cRock, Math.max(0, (t - 0.16) / 0.18));
    else tmp.copy(cRock).lerp(cAsh, Math.min(1, (t - 0.34) / 0.5));
    const shade = 0.9 + 0.1 * Math.sin(angle * 17 + t * 22);
    colors[i * 3] = tmp.r * shade;
    colors[i * 3 + 1] = tmp.g * shade;
    colors[i * 3 + 2] = tmp.b * shade;
  }
  coneGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  coneGeo.computeVertexNormals();
  const cone = new THREE.Mesh(
    coneGeo,
    createStylizedMaterial(0xffffff, {
      map: getRockTexture(),
      bumpMap: getRockTexture(),
      bumpScale: 1.4,
      flatShading: true,
      roughness: 0.96,
      vertexColors: true,
    })
  );
  cone.position.y = height / 2 - 2.5;
  group.add(cone);

  // Crater rim torus + glowing lava disc inside.
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(craterRadius, 1.7, 8, 28),
    createStylizedMaterial(0x3a302a, { map: getRockTexture(), flatShading: true, roughness: 0.97 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = craterY;
  group.add(rim);

  const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff5a14 });
  const lavaDisc = new THREE.Mesh(new THREE.CircleGeometry(craterRadius * 0.94, 28), lavaMat);
  lavaDisc.rotation.x = -Math.PI / 2;
  lavaDisc.position.y = craterY - 0.7;
  group.add(lavaDisc);

  // Lava streams: thin emissive ribbons running down the slopes.
  const streamMat = new THREE.MeshBasicMaterial({
    color: 0xff6a1e, transparent: true, opacity: 0.55,
  });
  const streams: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.7;
    const len = height * (0.42 + (i % 3) * 0.09);
    const stream = new THREE.Mesh(new THREE.PlaneGeometry(1.1 + (i % 2) * 0.5, len, 1, 6), streamMat);
    const slope = Math.atan2(radius, height);
    const midT = 0.78;
    const midR = radius * (1 - midT) + 0.6;
    stream.position.set(
      Math.cos(a) * midR,
      craterY - len * 0.42,
      Math.sin(a) * midR
    );
    stream.rotation.y = -a + Math.PI / 2;
    stream.rotation.x = -slope * 0.92;
    group.add(stream);
    streams.push(stream);
  }

  // Scattered basalt boulders + a few palms on the green skirt.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.2;
    const r = radius * (0.62 + (i % 4) * 0.09);
    const rock = buildRock({
      x: 0, y: 0, z: 0,
      scaleX: 1.6 + (i % 3), scaleY: 1.3 + (i % 4) * 0.6, scaleZ: 1.6 + (i % 2),
      rotation: a * 3, variant: i % 3,
    });
    rock.position.set(Math.cos(a) * r, Math.max(0.4, height * (1 - r / radius) - 3.4), Math.sin(a) * r);
    group.add(rock);
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const r = radius * 0.88;
    const { tree } = buildPalmTree({
      x: 0, y: 0, z: 0, height: 5.5 + (i % 3), lean: 0.16,
      rotation: a, fronds: 7, coconuts: 2,
    });
    tree.position.set(Math.cos(a) * r, 0.6, Math.sin(a) * r);
    group.add(tree);
  }

  // Foam ring lapping the base.
  const foamMat = new THREE.MeshBasicMaterial({
    color: 0xf7f2e8, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide,
  });
  const foam = new THREE.Mesh(new THREE.RingGeometry(radius * 1.02, radius * 1.24, 48), foamMat);
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.16;
  foam.renderOrder = 2;
  group.add(foam);

  // Smoke column: soft sprites looping upward; idle wisp when calm,
  // thick dark plume while warning/erupting.
  const smokeCanvas = document.createElement('canvas');
  smokeCanvas.width = 128;
  smokeCanvas.height = 128;
  const sctx = smokeCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(235,232,225,0.85)');
  grad.addColorStop(0.55, 'rgba(210,206,198,0.45)');
  grad.addColorStop(1, 'rgba(200,196,188,0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const smokeTex = new THREE.CanvasTexture(smokeCanvas);
  const smokeSprites: Array<{ sprite: THREE.Sprite; phase: number; drift: number }> = [];
  for (let i = 0; i < 20; i++) {
    const mat = new THREE.SpriteMaterial({
      map: smokeTex, color: 0x8d857c, transparent: true, opacity: 0, depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 7;
    group.add(sprite);
    smokeSprites.push({ sprite, phase: i / 20, drift: Math.sin(i * 12.9) * 2.2 });
  }

  // Permanent crater light (intensity animated; never added/removed).
  const craterLight = new THREE.PointLight(0xff6a22, 30, 95);
  craterLight.position.set(0, craterY + 3, 0);
  group.add(craterLight);

  const lavaIdle = new THREE.Color(0xd94e10);
  const lavaHot = new THREE.Color(0xffc21e);
  const update = (time: number, intensity: number) => {
    const k = Math.max(0, Math.min(1, intensity));
    const pulse = 0.5 + 0.5 * Math.sin(time * (2 + k * 7));
    lavaMat.color.copy(lavaIdle).lerp(lavaHot, 0.25 + k * 0.65 + pulse * 0.1);
    lavaDisc.position.y = craterY - 0.7 + k * 0.55 + Math.sin(time * 3.1) * 0.08 * (0.3 + k);
    streamMat.opacity = 0.4 + k * 0.55 + pulse * 0.08;
    craterLight.intensity = 26 + k * 190 + pulse * (8 + k * 60);
    foamMat.opacity = 0.38 + 0.16 * Math.sin(time * 1.6);
    const foamScale = 1 + Math.sin(time * 0.9) * 0.018;
    foam.scale.set(foamScale, foamScale, 1);
    // Smoke: each sprite loops crater -> sky over ~9s, faster/darker
    // and far more opaque as intensity rises.
    for (const s of smokeSprites) {
      const t = (time / (10 - k * 4.5) + s.phase) % 1;
      const rise = 26 + k * 26;
      s.sprite.position.set(
        s.drift * t + t * t * 9,
        craterY + 1.5 + t * rise,
        Math.cos(s.phase * 40) * 2.4 * t
      );
      const scale = 5 + t * (13 + k * 15);
      s.sprite.scale.setScalar(scale);
      const mat = s.sprite.material as THREE.SpriteMaterial;
      mat.color.setHex(k > 0.45 ? 0x4a423c : 0x8d857c);
      mat.opacity = (0.1 + k * 0.42) * Math.sin(Math.min(1, t * 1.15) * Math.PI);
    }
  };

  return { group, update };
}
