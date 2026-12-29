import * as THREE from 'three';
import { createSeededRandom, getTerrainHeight, getWorldLayout } from '../../shared/worldData';

export interface NatureDetail {
  group: THREE.Group;
  update: (time: number, playerX: number, playerZ: number) => void;
}

/**
 * Tapered, slightly curved grass blade with upward-biased normals so it blends
 * softly into the terrain lighting instead of looking like flat paper cards.
 */
function createBladeGeometry(width: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 1, 4);
  geo.translate(0, height / 2, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / height;
    pos.setX(i, pos.getX(i) * (1 - t * 0.92));
    pos.setZ(i, t * t * height * 0.28);
    const n = new THREE.Vector3(0, 1, 0.35).normalize();
    nrm.setXYZ(i, n.x, n.y, n.z);
  }
  pos.needsUpdate = true;
  nrm.needsUpdate = true;
  return geo;
}

function createWindGrassMaterial(uniforms: {
  uTime: { value: number };
  uPlayer: { value: THREE.Vector3 };
}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uPlayer = uniforms.uPlayer;

    shader.vertexShader =
      'uniform float uTime;\nuniform vec3 uPlayer;\nvarying float vBladeH;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        /* glsl */ `
          vBladeH = uv.y;
          vec4 bladeWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          vec3 rootWorld = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float bend = uv.y * uv.y;

          // Rolling wind gusts sweeping across the island
          float gust = sin(uTime * 1.35 + rootWorld.x * 0.16 + rootWorld.z * 0.11) * 0.5 + 0.5;
          float flutter = sin(uTime * 4.2 + rootWorld.x * 1.7 + rootWorld.z * 1.3) * 0.12;
          vec2 windDir = normalize(vec2(0.8, 0.45));
          bladeWorld.xz += windDir * (gust * 0.34 + flutter) * bend;
          bladeWorld.y -= gust * 0.06 * bend;

          // Grass parts around the player crab
          vec2 away = rootWorld.xz - uPlayer.xz;
          float pd = length(away);
          float push = (1.0 - smoothstep(0.4, 1.9, pd)) * bend;
          bladeWorld.xz += normalize(away + 0.0001) * push * 0.55;
          bladeWorld.y -= push * 0.22;

          vec4 mvPosition = viewMatrix * bladeWorld;
          gl_Position = projectionMatrix * mvPosition;
        `
      );

    shader.fragmentShader =
      'varying float vBladeH;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        /* glsl */ `
          #include <color_fragment>
          // Dark rooted base fading to sunlit translucent tips
          diffuseColor.rgb *= mix(0.58, 1.15, vBladeH);
        `
      );
  };

  return mat;
}

export function createNatureDetail(): NatureDetail {
  const group = new THREE.Group();
  const rand = createSeededRandom(77123);
  const layout = getWorldLayout();
  const uniforms = {
    uTime: { value: 0 },
    uPlayer: { value: new THREE.Vector3(9999, 0, 9999) },
  };

  const blocked = (x: number, z: number, gap: number): boolean => {
    for (const c of layout.colliders) {
      if (Math.hypot(x - c.x, z - c.z) < c.radius + gap) return true;
    }
    return false;
  };

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // ---------- Lush meadow grass on the green bluffs ----------
  const lushPalette = [0x5f8f45, 0x4d7a3a, 0x77a352, 0x6b9443, 0x86ad5c].map((c) => new THREE.Color(c));
  const lushMatrices: THREE.Matrix4[] = [];
  const lushColors: THREE.Color[] = [];

  let attempts = 0;
  let clumps = 0;
  while (clumps < 1100 && attempts < 9000) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 46;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const cy = getTerrainHeight(cx, cz);
    if (cy < 3.05 || blocked(cx, cz, 0.4)) continue;
    clumps++;

    const blades = 7 + Math.floor(rand() * 8);
    const base = lushPalette[Math.floor(rand() * lushPalette.length)];
    for (let b = 0; b < blades; b++) {
      const ox = cx + (rand() - 0.5) * 0.9;
      const oz = cz + (rand() - 0.5) * 0.9;
      dummy.position.set(ox, getTerrainHeight(ox, oz) - 0.02, oz);
      dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
      const s = 0.75 + rand() * 0.7;
      dummy.scale.set(s, s * (0.8 + rand() * 0.5), s);
      dummy.updateMatrix();
      lushMatrices.push(dummy.matrix.clone());
      tmpColor.copy(base).offsetHSL((rand() - 0.5) * 0.03, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.08);
      lushColors.push(tmpColor.clone());
    }
  }

  const grassMat = createWindGrassMaterial(uniforms);
  const lushGeo = createBladeGeometry(0.11, 0.62);
  const lushMesh = new THREE.InstancedMesh(lushGeo, grassMat, lushMatrices.length);
  lushMatrices.forEach((m, i) => {
    lushMesh.setMatrixAt(i, m);
    lushMesh.setColorAt(i, lushColors[i]);
  });
  lushMesh.instanceMatrix.needsUpdate = true;
  if (lushMesh.instanceColor) lushMesh.instanceColor.needsUpdate = true;
  lushMesh.receiveShadow = true;
  lushMesh.frustumCulled = false;
  group.add(lushMesh);

  // ---------- Tall golden dune grass scattered across the sand ----------
  const dunePalette = [0xb8b06a, 0x9fa45c, 0xc9bc7a, 0x8e9a55].map((c) => new THREE.Color(c));
  const duneMatrices: THREE.Matrix4[] = [];
  const duneColors: THREE.Color[] = [];
  attempts = 0;
  clumps = 0;
  while (clumps < 420 && attempts < 6000) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const r = 8 + Math.sqrt(rand()) * 52;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const cy = getTerrainHeight(cx, cz);
    if (cy < 0.9 || cy > 3.1 || blocked(cx, cz, 0.6)) continue;
    clumps++;

    const blades = 6 + Math.floor(rand() * 7);
    const base = dunePalette[Math.floor(rand() * dunePalette.length)];
    for (let b = 0; b < blades; b++) {
      const ox = cx + (rand() - 0.5) * 0.7;
      const oz = cz + (rand() - 0.5) * 0.7;
      dummy.position.set(ox, getTerrainHeight(ox, oz) - 0.03, oz);
      dummy.rotation.set((rand() - 0.5) * 0.5, rand() * Math.PI * 2, (rand() - 0.5) * 0.5);
      const s = 0.9 + rand() * 0.8;
      dummy.scale.set(s, s * (1.0 + rand() * 0.7), s);
      dummy.updateMatrix();
      duneMatrices.push(dummy.matrix.clone());
      tmpColor.copy(base).offsetHSL(0, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.1);
      duneColors.push(tmpColor.clone());
    }
  }

  const duneGeo = createBladeGeometry(0.07, 0.95);
  const duneMesh = new THREE.InstancedMesh(duneGeo, grassMat, duneMatrices.length);
  duneMatrices.forEach((m, i) => {
    duneMesh.setMatrixAt(i, m);
    duneMesh.setColorAt(i, duneColors[i]);
  });
  duneMesh.instanceMatrix.needsUpdate = true;
  if (duneMesh.instanceColor) duneMesh.instanceColor.needsUpdate = true;
  duneMesh.receiveShadow = true;
  duneMesh.frustumCulled = false;
  group.add(duneMesh);

  // ---------- Scattered beach pebbles & shell grit ----------
  const pebbleGeo = new THREE.DodecahedronGeometry(0.075, 0);
  const pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0, flatShading: true });
  const pebblePalette = [0x8c8a85, 0xa39c8e, 0x6f6b66, 0xc4b8a2, 0x7d7468, 0xd9cfbd].map(
    (c) => new THREE.Color(c)
  );
  const pebbleCount = 2200;
  const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
  let placed = 0;
  attempts = 0;
  while (placed < pebbleCount && attempts < 20000) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 72;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = getTerrainHeight(x, z);
    if (y < -0.45 || y > 3.0) continue;
    // Denser near the tideline
    if (y > 1.2 && rand() < 0.55) continue;
    dummy.position.set(x, y + 0.015, z);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    const s = 0.5 + rand() * 1.6;
    dummy.scale.set(s * (1 + rand() * 0.6), s * 0.45, s);
    dummy.updateMatrix();
    pebbles.setMatrixAt(placed, dummy.matrix);
    pebbles.setColorAt(placed, pebblePalette[Math.floor(rand() * pebblePalette.length)]);
    placed++;
  }
  pebbles.count = placed;
  pebbles.instanceMatrix.needsUpdate = true;
  if (pebbles.instanceColor) pebbles.instanceColor.needsUpdate = true;
  pebbles.receiveShadow = true;
  pebbles.frustumCulled = false;
  group.add(pebbles);

  const update = (time: number, playerX: number, playerZ: number) => {
    uniforms.uTime.value = time;
    uniforms.uPlayer.value.set(playerX, 0, playerZ);
  };

  return { group, update };
}
