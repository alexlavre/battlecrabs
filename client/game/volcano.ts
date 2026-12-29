import * as THREE from 'three';
import { VOLCANO_ISLAND } from '../../shared/worldData';
import { createStylizedMaterial, getRockTexture, getSandTexture } from './toonMaterials';

/**
 * Volcano island visuals: a stratocone with radial erosion gullies, a
 * custom shader (slope/ash coloring, pulsing emissive cracks, fresnel
 * rim, heat-shimmer vertex wobble), lava-flow ribbons that advance down
 * the gullies on eruption and cool yellow-white -> orange -> red ->
 * obsidian black over ~45s (leaving glossy obsidian streaks), a
 * bubbling lava lake, a parasitic flank cone, basalt columns, a
 * billowing smoke column, ash fall, and continuous lava spit/bombs
 * that splash and cool on the slopes.
 *
 * Perf: one shader material for cone/rim/flank cone, merged ribbon
 * geometry, instanced columns/bombs, pooled Points for spit/ash.
 * The crater point light is permanent (intensity animated only), so
 * the scene light count never changes and nothing recompiles.
 * Gameplay/damage live on the server and are untouched here.
 */

export type VolcanoPhase = 'idle' | 'warning' | 'erupting';

const { x: VX, z: VZ, radius: RADIUS, height: HEIGHT, craterY: CRATER_Y, craterRadius: CRATER_R } =
  VOLCANO_ISLAND;

/** Seconds for a fresh flow front to run from crater to its toe. */
const FLOW_FRONT_SEC = 9;
/** Flow toe height (t: 0 base, 1 rim). Flows stop partway down. */
const FLOW_TOE_T = 0.22;
/** Cooling time constant: heat = exp(-age / tau); ~obsidian by 45s. */
const COOL_TAU_SEC = 15;

/** Erosion gullies carved into the cone; lava flows follow these. */
const GULLY_COUNT = 14;
const gullyAngle = (i: number): number =>
  (i / GULLY_COUNT) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.14;
/** Gullies meander slightly as they descend. */
const gullyCenter = (i: number, t: number): number =>
  gullyAngle(i) + Math.sin(t * 5.2 + i * 1.71) * 0.05 * (1 - t);

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Nearest gully channel to an angle at height t: mask 0..1 + channel id. */
function channelInfo(angle: number, t: number): { mask: number; id: number } {
  let best = 0;
  let bestId = 0;
  const width = 0.05 + 0.055 * (1 - t);
  for (let i = 0; i < GULLY_COUNT; i++) {
    const d = wrapAngle(angle - gullyCenter(i, t));
    const m = Math.exp(-(d * d) / (width * width));
    if (m > best) {
      best = m;
      bestId = i;
    }
  }
  return { mask: best, id: bestId };
}

/** Stratocone profile: gentle apron, steep summit. t: 0 base, 1 rim. */
function profileRadius(t: number, radius: number, craterR: number): number {
  return craterR + (radius - craterR) * Math.pow(1 - t, 0.72);
}

/** Cone surface radius at height t / angle, with ridges + gully carve. */
function surfaceRadius(t: number, angle: number, radius: number, craterR: number, seed: number): number {
  const base = profileRadius(t, radius, craterR);
  const ridge =
    Math.sin(angle * 3 + 1.3 + seed) * 1.5 +
    Math.sin(angle * 7 - t * 3.1 + seed * 2) * 0.85 +
    Math.sin(angle * 13 + t * 6.4) * 0.42 +
    Math.sin(angle * 23 - t * 11) * 0.2;
  const { mask } = channelInfo(angle, t);
  const carve = mask * 2.3 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.7);
  return Math.max(1.2, base + ridge * (1 - t * 0.55) * (radius / RADIUS) - carve * (radius / RADIUS));
}

/** Approx surface height for a radial distance (for spit splashes). */
function surfaceYAtRadius(r: number): number {
  if (r <= CRATER_R) return CRATER_Y - 2;
  const frac = Math.min(1, Math.max(0, (r - CRATER_R) / (RADIUS - CRATER_R)));
  const t = 1 - Math.pow(frac, 1 / 0.72);
  return t * HEIGHT - 2.5;
}

const HEAT_RAMP_GLSL = /* glsl */ `
  vec3 heatRamp(float h) {
    h = clamp(h, 0.0, 1.0);
    vec3 c = mix(vec3(0.012, 0.010, 0.014), vec3(0.28, 0.015, 0.0), smoothstep(0.02, 0.20, h));
    c = mix(c, vec3(0.88, 0.09, 0.01), smoothstep(0.20, 0.42, h));
    c = mix(c, vec3(1.0, 0.38, 0.03), smoothstep(0.42, 0.62, h));
    c = mix(c, vec3(1.0, 0.74, 0.14), smoothstep(0.62, 0.82, h));
    c = mix(c, vec3(1.0, 0.96, 0.78), smoothstep(0.82, 1.0, h));
    return c;
  }
  float volcHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float volcNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(volcHash(i), volcHash(i + vec2(1.0, 0.0)), u.x),
      mix(volcHash(i + vec2(0.0, 1.0)), volcHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float volcFbm(vec2 p) {
    float v = 0.0;
    float a = 0.55;
    for (int i = 0; i < 4; i++) {
      v += a * volcNoise(p);
      p = p * 2.03 + vec2(17.3, 9.1);
      a *= 0.55;
    }
    return v;
  }
`;

interface VolcanoUniforms {
  uTime: { value: number };
  uIntensity: { value: number };
  uFlowTime: { value: number };
  uFlowSeed: { value: number };
  uStreak: { value: number };
}

/**
 * Cone material: MeshStandardMaterial + injected shader. Slope/ash
 * coloring, emissive cracks pulsing with eruption intensity, in-shader
 * lava flow + cooling inside the gullies, obsidian gloss, fresnel rim.
 * aVolc attribute: (heightT, gullyMask, channelId).
 */
function createConeMaterial(uniforms: VolcanoUniforms): THREE.MeshStandardMaterial {
  const rockTex = getRockTexture();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: rockTex,
    bumpMap: rockTex,
    bumpScale: 1.6,
    roughness: 0.96,
    metalness: 0.02,
    // Explicitly opaque and double-sided: the cone must never vanish
    // to alpha or winding issues (crater bowl faces inward anyway).
    transparent: false,
    opacity: 1,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uIntensity = uniforms.uIntensity;
    shader.uniforms.uFlowTime = uniforms.uFlowTime;
    shader.uniforms.uFlowSeed = uniforms.uFlowSeed;
    shader.uniforms.uStreak = uniforms.uStreak;
    shader.vertexShader =
      `attribute vec3 aVolc;\nvarying vec3 vVolc;\nvarying vec3 vVolcLocal;\nuniform float uTime;\nuniform float uIntensity;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vVolc = aVolc;
         vVolcLocal = position;
         // Heat shimmer: tiny vertex wobble near the crater while hot.
         float shimmer = smoothstep(16.0, 31.0, position.y) * uIntensity;
         transformed.x += sin(uTime * 11.0 + position.y * 1.7 + position.z * 0.6) * 0.055 * shimmer;
         transformed.z += cos(uTime * 9.3 + position.y * 1.4 + position.x * 0.6) * 0.055 * shimmer;`
      );
    shader.fragmentShader =
      `uniform float uTime;\nuniform float uIntensity;\nuniform float uFlowTime;\nuniform float uFlowSeed;\nuniform float uStreak;\nvarying vec3 vVolc;\nvarying vec3 vVolcLocal;\nfloat gFlowMask;\nfloat gHeat;\n` +
      HEAT_RAMP_GLSL +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           {
             float t = clamp(vVolc.x, 0.0, 1.0);
             // Ash darkening toward the summit, broken by noise fields.
             float ashN = volcFbm(vVolcLocal.xz * 0.07 + vVolcLocal.y * 0.05);
             float ash = smoothstep(0.5, 0.95, t) * (0.45 + 0.55 * ashN);
             diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.145, 0.13), ash * 0.75);
             // Lava flow state in this gully: front arrival + cooling age.
             float arrival = (1.0 - t) / ${(1 - FLOW_TOE_T).toFixed(3)} * ${FLOW_FRONT_SEC.toFixed(1)};
             float age = uFlowTime - arrival;
             float passed = smoothstep(-0.7, 0.7, age) * step(${FLOW_TOE_T.toFixed(3)} - 0.06, t);
             float gullyActive = step(volcHash(vec2(vVolc.z * 7.31, uFlowSeed)), 0.62);
             gFlowMask = vVolc.y * gullyActive * passed;
             gHeat = exp(-max(age, 0.0) / ${COOL_TAU_SEC.toFixed(1)}) * passed;
             // Cooled flow reads as near-black obsidian glass.
             diffuseColor.rgb = mix(
               diffuseColor.rgb, vec3(0.012, 0.010, 0.014),
               gFlowMask * uStreak * (1.0 - gHeat * 0.85)
             );
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           // Obsidian (and molten lava) is glossy against matte basalt.
           roughnessFactor = mix(roughnessFactor, 0.16, gFlowMask * uStreak);`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           {
             float t = clamp(vVolc.x, 0.0, 1.0);
             // Glowing crack network on the upper cone, breathing with
             // eruption intensity (faint idle glow, fierce while erupting).
             float crackN = volcFbm(vVolcLocal.xz * 0.32 + vec2(0.0, vVolcLocal.y * 0.22));
             float crack = 1.0 - smoothstep(0.0, 0.045, abs(crackN - 0.5))
               * smoothstep(0.32, 0.78, t);
             float breathe = 0.75 + 0.25 * sin(uTime * (1.6 + uIntensity * 5.0) + crackN * 21.0);
             totalEmissiveRadiance += heatRamp(0.5 + 0.34 * uIntensity)
               * crack * (0.16 + uIntensity * 1.7) * breathe;
             // Molten flow in the gullies, scrolling downhill, cooling
             // through the heat ramp to obsidian.
             float scroll = volcFbm(vec2(vVolc.z * 37.0, t * 16.0 + uTime * (0.35 + 1.9 * gHeat)));
             float molten = gFlowMask * smoothstep(0.015, 0.22, gHeat) * (0.55 + 0.6 * scroll);
             totalEmissiveRadiance += heatRamp(gHeat) * molten * 2.7;
             // Warm fresnel rim so the silhouette glows against the sky.
             float fres = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 3.0);
             totalEmissiveRadiance += vec3(1.0, 0.42, 0.15) * fres
               * (0.04 + uIntensity * 0.38) * smoothstep(0.35, 1.0, t);
           }`
        );
  };
  mat.customProgramCacheKey = () => 'battlecrabs-volcano-cone';
  return mat;
}

/**
 * Stratocone geometry: radial grid with gully carving, irregular crater
 * rim, and an inner bowl descending to the lava lake. Vertex colors by
 * height/channel; aVolc attribute feeds the cone shader.
 */
function buildConeGeometry(radius: number, height: number, craterR: number, seed: number): THREE.BufferGeometry {
  const radial = 160;
  const outerRings = 56;
  const bowlRings = 10;
  const rows = outerRings + 1 + bowlRings;
  const cols = radial + 1;
  const positions = new Float32Array(rows * cols * 3);
  const colors = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const aVolc = new Float32Array(rows * cols * 3);
  const cGreen = new THREE.Color(0x4d7a3d);
  const cDry = new THREE.Color(0x7a6a44);
  const cRock = new THREE.Color(0x55483f);
  const cBasalt = new THREE.Color(0x33291f);
  const cAsh = new THREE.Color(0x2a2320);
  const tmp = new THREE.Color();

  for (let row = 0; row < rows; row++) {
    const isBowl = row > outerRings;
    const u = Math.min(1, row / outerRings);
    // Denser rings near the summit where curvature is highest.
    const t = 1 - Math.pow(1 - u, 1.45);
    const bowlS = isBowl ? (row - outerRings) / bowlRings : 0;
    for (let col = 0; col < cols; col++) {
      const angle = (col / radial) * Math.PI * 2;
      const idx = row * cols + col;
      let r: number;
      let y: number;
      let tt = t;
      if (!isBowl) {
        r = surfaceRadius(t, angle, radius, craterR, seed);
        y = t * height - 2.5;
        // Irregular rim: the summit ring rises/falls around its circuit.
        if (t > 0.96) {
          y += (Math.sin(angle * 5 + seed) * 0.7 + Math.sin(angle * 11 + 2.1) * 0.45) * ((t - 0.96) / 0.04);
        }
      } else {
        // Inner bowl: rim down to the lava lake shore.
        const rimY = height - 2.5 + Math.sin(angle * 5 + seed) * 0.7 + Math.sin(angle * 11 + 2.1) * 0.45;
        r = THREE.MathUtils.lerp(craterR * 0.98, craterR * 0.34, Math.pow(bowlS, 0.8));
        y = rimY - bowlS * (height * 0.1 + 1.2);
        tt = 1 + bowlS * 0.12;
      }
      positions[idx * 3] = Math.cos(angle) * r;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = Math.sin(angle) * r;

      const { mask, id } = channelInfo(angle, Math.min(1, tt));
      if (tt < 0.3) tmp.copy(cGreen).lerp(cDry, Math.max(0, (tt - 0.14) / 0.16));
      else if (tt < 0.55) tmp.copy(cDry).lerp(cRock, (tt - 0.3) / 0.25);
      else tmp.copy(cRock).lerp(cAsh, Math.min(1, (tt - 0.55) / 0.45));
      // Gully floors are dark basalt/old-flow rock.
      tmp.lerp(cBasalt, mask * 0.55 * Math.min(1, tt * 1.6));
      const grain = Math.sin(angle * 127.1 + tt * 311.7) * 43758.5453;
      const shade = 0.92 + (grain - Math.floor(grain)) * 0.14;
      colors[idx * 3] = tmp.r * shade;
      colors[idx * 3 + 1] = tmp.g * shade;
      colors[idx * 3 + 2] = tmp.b * shade;

      uvs[idx * 2] = (col / radial) * 8;
      uvs[idx * 2 + 1] = tt * 3;
      aVolc[idx * 3] = tt;
      aVolc[idx * 3 + 1] = isBowl ? 0 : mask;
      aVolc[idx * 3 + 2] = id;
    }
  }

  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row++) {
    for (let col = 0; col < radial; col++) {
      const a = row * cols + col;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aVolc', new THREE.BufferAttribute(aVolc, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Lava-flow ribbons: one merged strip per gully, hugging the slope.
 * Shader advances the flow front on eruption, scrolls molten noise,
 * then cools through the heat ramp into glossy obsidian streaks.
 * uv: u across (-1..1), v along flow (0 crater, 1 toe).
 */
function buildFlowRibbons(uniforms: VolcanoUniforms): THREE.Mesh {
  const segments = 44;
  const positions: number[] = [];
  const uvs: number[] = [];
  const channels: number[] = [];
  const indices: number[] = [];
  let vert = 0;
  for (let g = 0; g < GULLY_COUNT; g++) {
    for (let s = 0; s <= segments; s++) {
      const v = s / segments;
      const t = THREE.MathUtils.lerp(0.995, FLOW_TOE_T, Math.pow(v, 0.92));
      const angle = gullyCenter(g, t);
      const r = surfaceRadius(t, angle, RADIUS, CRATER_R, 0);
      const y = t * HEIGHT - 2.5;
      // Approximate slope normal so the ribbon floats just off the rock.
      const nx = Math.cos(angle) * HEIGHT;
      const nz = Math.sin(angle) * HEIGHT;
      const ny = RADIUS;
      const nLen = Math.hypot(nx, ny, nz);
      const cx = Math.cos(angle) * r + (nx / nLen) * 0.24;
      const cy = y + (ny / nLen) * 0.24;
      const cz = Math.sin(angle) * r + (nz / nLen) * 0.24;
      // Tangent across the channel (perpendicular to flow direction).
      const tx = -Math.sin(angle);
      const tz = Math.cos(angle);
      const halfW = (0.55 + 1.7 * (1 - t)) * (0.8 + 0.3 * Math.sin(v * 9 + g * 2.3));
      for (const side of [-1, 1]) {
        positions.push(cx + tx * halfW * side, cy, cz + tz * halfW * side);
        uvs.push(side, v);
        channels.push(g);
      }
      if (s < segments) {
        const a = vert + s * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    vert += (segments + 1) * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aChannel', new THREE.Float32BufferAttribute(channels, 1));
  geo.setIndex(indices);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uFlowTime: { value: 80 },
        uFlowSeed: { value: 0 },
        uStreak: { value: 0.45 },
      },
    ]),
    vertexShader: /* glsl */ `
      attribute float aChannel;
      varying vec2 vUv;
      varying float vChannel;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vChannel = aChannel;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uFlowTime;
      uniform float uFlowSeed;
      uniform float uStreak;
      varying vec2 vUv;
      varying float vChannel;
      #include <fog_pars_fragment>
      ${HEAT_RAMP_GLSL}
      void main() {
        float flowActive = step(volcHash(vec2(vChannel * 7.31, uFlowSeed)), 0.62);
        float front = clamp(uFlowTime / ${FLOW_FRONT_SEC.toFixed(1)}, 0.0, 1.12);
        float passed = 1.0 - smoothstep(front - 0.045, front, vUv.y);
        float age = uFlowTime - vUv.y * ${FLOW_FRONT_SEC.toFixed(1)};
        float heat = exp(-max(age, 0.0) / ${COOL_TAU_SEC.toFixed(1)}) * passed;
        // Scrolling molten texture; crust plates form as it cools.
        float scroll = volcFbm(vec2(vChannel * 41.0 + vUv.x * 1.6,
          vUv.y * 24.0 - uTime * (0.25 + 1.7 * heat)));
        float crust = smoothstep(0.42, 0.78,
          volcFbm(vec2(vChannel * 13.0 + vUv.x * 3.0, vUv.y * 30.0))) * (1.0 - heat);
        vec3 col = heatRamp(heat) * (0.65 + 0.7 * scroll);
        col = mix(col, vec3(0.014, 0.012, 0.016), crust * 0.88);
        // Glossy obsidian sheen once cooled.
        col += vec3(0.10, 0.11, 0.13) * crust * pow(1.0 - abs(vUv.x), 2.0);
        float edge = pow(1.0 - abs(vUv.x), 1.4);
        float alpha = edge * flowActive * passed * uStreak * (0.6 + 0.4 * scroll);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }
    `,
  });
  // Share the live uniform objects (merge() cloned them).
  mat.uniforms.uTime = uniforms.uTime;
  mat.uniforms.uIntensity = uniforms.uIntensity;
  mat.uniforms.uFlowTime = uniforms.uFlowTime;
  mat.uniforms.uFlowSeed = uniforms.uFlowSeed;
  mat.uniforms.uStreak = uniforms.uStreak;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return mesh;
}

/** Bubbling lava lake: dark crust plates, glowing cracks, bubble pops. */
function buildLavaLake(uniforms: VolcanoUniforms): THREE.Mesh {
  const geo = new THREE.CircleGeometry(CRATER_R * 0.88, 48);
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uTime: { value: 0 }, uIntensity: { value: 0 } },
    ]),
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      ${HEAT_RAMP_GLSL}
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        // Slowly drifting crust plates with molten cracks between them.
        float n = volcFbm(vUv * 7.0 + vec2(uTime * 0.016, -uTime * 0.011));
        float crack = 1.0 - smoothstep(0.0, 0.07, abs(n - 0.5));
        float plate = volcFbm(vUv * 3.4 - uTime * 0.006);
        float heat = 0.55 + 0.4 * uIntensity + 0.12 * sin(uTime * (1.4 + uIntensity * 4.0) + n * 17.0);
        vec3 col = mix(vec3(0.05, 0.03, 0.028), vec3(0.13, 0.07, 0.05), plate);
        col += heatRamp(heat) * (crack * (1.1 + uIntensity * 1.8) + 0.16 + uIntensity * 0.35);
        // Bubble pops: brief bright domes swelling and bursting.
        float bub = sin(vUv.x * 44.0 + uTime * 2.1) * sin(vUv.y * 39.0 - uTime * 1.8);
        col += heatRamp(0.92) * smoothstep(0.93, 1.0, bub) * (0.35 + uIntensity * 0.9);
        col *= 1.0 - smoothstep(0.82, 1.0, r) * 0.55; // dark shore ring
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });
  mat.uniforms.uTime = uniforms.uTime;
  mat.uniforms.uIntensity = uniforms.uIntensity;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = CRATER_Y - 2.1;
  return mesh;
}

/**
 * Exact cone surface height at a radial distance + angle, solving the
 * same profile/ridge/carve math the geometry uses, so dressing (palms,
 * boulders) sits on the rock instead of floating above the apron.
 */
export function volcanoSurfaceYAtRadius(r: number, angle?: number): number {
  if (angle === undefined) return surfaceYAtRadius(r);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    // surfaceRadius decreases as t rises.
    if (surfaceRadius(mid, angle, RADIUS, CRATER_R, 0) > r) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2) * HEIGHT - 2.5;
}

const SPIT_COUNT = 240;
const BOMB_COUNT = 26;
const ASH_COUNT = 320;
const SMOKE_COUNT = 34;

export function buildVolcanoIsland(): {
  group: THREE.Group;
  update: (time: number, intensity: number, phase: VolcanoPhase) => void;
} {
  const group = new THREE.Group();
  group.position.set(VX, 0, VZ);

  const uniforms: VolcanoUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0 },
    // Start as old obsidian streaks from some long-ago eruption.
    uFlowTime: { value: 80 },
    uFlowSeed: { value: 0 },
    uStreak: { value: 0.45 },
  };
  const coneMat = createConeMaterial(uniforms);

  // Volcanic-sand apron skirt fading into the sea.
  const apron = new THREE.Mesh(
    new THREE.ConeGeometry(RADIUS * 1.2, 7.5, 48, 3),
    createStylizedMaterial(0xb99a6e, { map: getSandTexture(), roughness: 0.97 })
  );
  apron.position.y = -1.9;
  group.add(apron);

  // Main stratocone + parasitic flank cone (toward the crab island).
  const cone = new THREE.Mesh(buildConeGeometry(RADIUS, HEIGHT, CRATER_R, 0), coneMat);
  cone.frustumCulled = false;
  group.add(cone);
  const flankAngle = Math.atan2(-VZ, -VX); // direction back to crab island
  const flank = new THREE.Mesh(buildConeGeometry(13.5, 12.5, 2.7, 4.2), coneMat);
  flank.position.set(Math.cos(flankAngle) * 25, -1.2, Math.sin(flankAngle) * 25);
  flank.frustumCulled = false;
  group.add(flank);
  const flankGlowMat = new THREE.MeshBasicMaterial({ color: 0xd94e10 });
  const flankGlow = new THREE.Mesh(new THREE.CircleGeometry(2.2, 20), flankGlowMat);
  flankGlow.rotation.x = -Math.PI / 2;
  flankGlow.position.set(flank.position.x, 9.6, flank.position.z);
  group.add(flankGlow);

  // Lava lake + flow ribbons down the gullies.
  const lake = buildLavaLake(uniforms);
  group.add(lake);
  group.add(buildFlowRibbons(uniforms));

  // Basalt columns: hexagonal pillars clustered at the shoreline.
  const columnGeo = new THREE.CylinderGeometry(0.55, 0.72, 1, 6);
  const columnMat = createStylizedMaterial(0x4a4038, {
    map: getRockTexture(), flatShading: true, roughness: 0.95,
  });
  const columns = new THREE.InstancedMesh(columnGeo, columnMat, 120);
  {
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let placed = 0;
    for (let cluster = 0; cluster < 6 && placed < 120; cluster++) {
      const ca = (cluster / 6) * Math.PI * 2 + 0.55;
      for (let i = 0; i < 20 && placed < 120; i++) {
        const a = ca + Math.sin(placed * 12.9) * 0.09;
        const r = RADIUS * (0.98 + ((placed * 37) % 10) * 0.016);
        const h = 1.6 + ((placed * 53) % 10) * 0.55;
        dummy.position.set(Math.cos(a) * r, h / 2 - 1.1, Math.sin(a) * r);
        dummy.rotation.set(Math.sin(placed * 7.1) * 0.06, placed * 1.3, Math.cos(placed * 5.3) * 0.06);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        columns.setMatrixAt(placed, dummy.matrix);
        const shade = 0.75 + ((placed * 29) % 10) * 0.05;
        columns.setColorAt(placed, col.setRGB(shade, shade * 0.94, shade * 0.88));
        placed++;
      }
    }
    columns.instanceMatrix.needsUpdate = true;
    if (columns.instanceColor) columns.instanceColor.needsUpdate = true;
  }
  group.add(columns);

  // Foam ring lapping the base.
  const foamMat = new THREE.MeshBasicMaterial({
    color: 0xf7f2e8, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide,
  });
  const foam = new THREE.Mesh(new THREE.RingGeometry(RADIUS * 1.04, RADIUS * 1.27, 56), foamMat);
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.16;
  foam.renderOrder = 2;
  group.add(foam);

  // Smoke column: billowing sprites, dark at the base, pale at the top,
  // drifting toward the crab island on the trade wind.
  const smokeCanvas = document.createElement('canvas');
  smokeCanvas.width = 128;
  smokeCanvas.height = 128;
  const sctx = smokeCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(240,237,230,0.9)');
  grad.addColorStop(0.5, 'rgba(214,210,202,0.5)');
  grad.addColorStop(1, 'rgba(200,196,188,0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const smokeTex = new THREE.CanvasTexture(smokeCanvas);
  const smokeSprites: Array<{ sprite: THREE.Sprite; phase: number; drift: number; spin: number }> = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const mat = new THREE.SpriteMaterial({
      map: smokeTex, color: 0x8d857c, transparent: true, opacity: 0, depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 7;
    group.add(sprite);
    smokeSprites.push({
      sprite,
      phase: i / SMOKE_COUNT,
      drift: Math.sin(i * 12.9) * 2.6,
      spin: (i % 2 === 0 ? 1 : -1) * (0.05 + (i % 5) * 0.02),
    });
  }
  const smokeDark = new THREE.Color(0x38302a);
  const smokePale = new THREE.Color(0x9a9288);
  const smokeTmp = new THREE.Color();

  // Ash fall: grey motes drifting downwind during/after an eruption.
  const ashPos = new Float32Array(ASH_COUNT * 3);
  const ashSeed = new Float32Array(ASH_COUNT);
  for (let i = 0; i < ASH_COUNT; i++) {
    ashPos[i * 3] = (Math.sin(i * 37.7) * 0.5 + 0.5) * 150 - 30;
    ashPos[i * 3 + 1] = ((i * 53) % 60) + 2;
    ashPos[i * 3 + 2] = (Math.cos(i * 23.3) * 0.5 + 0.5) * 130 - 25;
    ashSeed[i] = i * 1.618;
  }
  const ashGeo = new THREE.BufferGeometry();
  ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
  const ashMat = new THREE.PointsMaterial({
    color: 0x6f665c, size: 0.6, sizeAttenuation: true,
    transparent: true, opacity: 0, depthWrite: false,
  });
  const ash = new THREE.Points(ashGeo, ashMat);
  ash.frustumCulled = false;
  ash.renderOrder = 6;
  group.add(ash);

  // Lava spit: glowing blobs spat from the crater, splashing onto the
  // slopes where they stick and cool to black before recycling.
  const spitPos = new Float32Array(SPIT_COUNT * 3);
  const spitCol = new Float32Array(SPIT_COUNT * 3);
  const spitVel = new Float32Array(SPIT_COUNT * 3);
  const spitLife = new Float32Array(SPIT_COUNT); // <=0 dead, else seconds left
  const spitStuck = new Uint8Array(SPIT_COUNT);
  for (let i = 0; i < SPIT_COUNT; i++) spitPos[i * 3 + 1] = -50;
  const spitGeo = new THREE.BufferGeometry();
  spitGeo.setAttribute('position', new THREE.BufferAttribute(spitPos, 3));
  spitGeo.setAttribute('color', new THREE.BufferAttribute(spitCol, 3));
  const spit = new THREE.Points(spitGeo, new THREE.PointsMaterial({
    size: 1.15, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 0.95, depthWrite: false,
  }));
  spit.frustumCulled = false;
  spit.renderOrder = 6;
  group.add(spit);
  let spitCursor = 0;
  let spitAccum = 0;

  // Lava bombs: bigger chunks arcing out and cooling on the slopes.
  const bombGeo = new THREE.IcosahedronGeometry(0.55, 0);
  const bombs = new THREE.InstancedMesh(
    bombGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), BOMB_COUNT
  );
  bombs.frustumCulled = false;
  group.add(bombs);
  const bombState = Array.from({ length: BOMB_COUNT }, () => ({
    active: false, stuck: false, life: 0,
    x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, spin: Math.random() * 9,
  }));
  const bombDummy = new THREE.Object3D();
  const bombCol = new THREE.Color();
  let bombCursor = 0;
  let bombAccum = 0;
  for (let i = 0; i < BOMB_COUNT; i++) {
    bombDummy.position.set(0, -50, 0);
    bombDummy.scale.setScalar(0.001);
    bombDummy.updateMatrix();
    bombs.setMatrixAt(i, bombDummy.matrix);
    bombs.setColorAt(i, bombCol.setHex(0x000000));
  }

  // Permanent crater light (intensity animated; never added/removed).
  const craterLight = new THREE.PointLight(0xff6a22, 30, 110);
  craterLight.position.set(0, CRATER_Y + 3.5, 0);
  group.add(craterLight);

  const heatColor = (h: number, out: THREE.Color): THREE.Color => {
    // JS mirror of the shader heat ramp for particles/instances.
    const stops: Array<[number, number, number, number]> = [
      [0, 0.012, 0.01, 0.014], [0.2, 0.28, 0.015, 0], [0.42, 0.88, 0.09, 0.01],
      [0.62, 1, 0.38, 0.03], [0.82, 1, 0.74, 0.14], [1, 1, 0.96, 0.78],
    ];
    const x = Math.min(1, Math.max(0, h));
    for (let i = 1; i < stops.length; i++) {
      if (x <= stops[i][0]) {
        const f = (x - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
        return out.setRGB(
          stops[i - 1][1] + (stops[i][1] - stops[i - 1][1]) * f,
          stops[i - 1][2] + (stops[i][2] - stops[i - 1][2]) * f,
          stops[i - 1][3] + (stops[i][3] - stops[i - 1][3]) * f
        );
      }
    }
    return out.setRGB(1, 0.96, 0.78);
  };
  const tmpCol = new THREE.Color();

  let lastTime = -1;
  let smoothIntensity = 0;
  let prevPhase: VolcanoPhase = 'idle';
  let flowStart: number | null = null;
  let flowSeed = 0;

  const update = (time: number, intensity: number, phase: VolcanoPhase) => {
    const dt = lastTime < 0 ? 0.016 : Math.min(0.05, Math.max(0, time - lastTime));
    lastTime = time;
    const k = Math.max(0, Math.min(1, intensity));
    smoothIntensity += (k - smoothIntensity) * Math.min(1, dt * 2.2);
    const sk = smoothIntensity;

    // Eruption onset: fresh lava starts running down the gullies.
    if (phase === 'erupting' && prevPhase !== 'erupting') {
      flowStart = time;
      flowSeed += 1.37;
    }
    prevPhase = phase;
    const flowTime = flowStart === null ? 80 : time - flowStart;
    uniforms.uTime.value = time;
    uniforms.uIntensity.value = sk;
    uniforms.uFlowTime.value = flowTime;
    uniforms.uFlowSeed.value = flowSeed;
    // Obsidian streaks: full strength fresh, fading to a faint old-flow
    // baseline over the next minute so the cone keeps its scars.
    uniforms.uStreak.value =
      flowStart === null ? 0.45 : 0.45 + 0.55 * Math.exp(-Math.max(0, flowTime - 45) / 30);

    const pulse = 0.5 + 0.5 * Math.sin(time * (2 + sk * 7));
    const flicker = Math.sin(time * 37.3) * Math.sin(time * 23.7 + 1.3);
    craterLight.intensity = 26 + sk * 230 + pulse * (8 + sk * 70) + flicker * sk * 26;
    lake.position.y = CRATER_Y - 2.1 + sk * 0.5 + Math.sin(time * 3.1) * 0.07 * (0.3 + sk);
    flankGlowMat.color.copy(heatColor(0.45 + sk * 0.4 + pulse * 0.08, tmpCol));
    foamMat.opacity = 0.38 + 0.16 * Math.sin(time * 1.6);
    const foamScale = 1 + Math.sin(time * 0.9) * 0.018;
    foam.scale.set(foamScale, foamScale, 1);
    // Ground-shake tremor through the whole edifice while erupting.
    group.position.y = Math.sin(time * 43) * 0.045 * sk + Math.sin(time * 29.7) * 0.03 * sk;

    // Smoke column billow.
    for (const s of smokeSprites) {
      const t = (time / (11 - sk * 5) + s.phase) % 1;
      const rise = 27 + sk * 30;
      s.sprite.position.set(
        s.drift * t + t * t * (10 + sk * 8),
        CRATER_Y + 1.5 + t * rise,
        Math.cos(s.phase * 40) * 2.6 * t + t * t * 5
      );
      const billow = 1 + 0.16 * Math.sin(time * 1.7 + s.phase * 31);
      s.sprite.scale.setScalar((5.5 + t * (14 + sk * 17)) * billow);
      const mat = s.sprite.material as THREE.SpriteMaterial;
      mat.rotation += s.spin * dt * (1 + sk * 2);
      smokeTmp.copy(smokeDark).lerp(smokePale, Math.min(1, t * 1.2 + (1 - sk) * 0.4));
      mat.color.copy(smokeTmp);
      mat.opacity = (0.1 + sk * 0.46) * Math.sin(Math.min(1, t * 1.12) * Math.PI);
    }

    // Ash fall, fading in with the eruption and lingering after.
    const ashTarget = phase === 'erupting' ? 0.55 : phase === 'warning' ? 0.18 : flowTime < 40 ? 0.3 : 0;
    ashMat.opacity += (ashTarget - ashMat.opacity) * Math.min(1, dt * 0.8);
    if (ashMat.opacity > 0.01) {
      for (let i = 0; i < ASH_COUNT; i++) {
        const j = i * 3;
        ashPos[j] += (2.2 + Math.sin(time * 0.9 + ashSeed[i]) * 1.1) * dt;
        ashPos[j + 1] -= (1.6 + (ashSeed[i] % 1.7)) * dt;
        ashPos[j + 2] += (1.3 + Math.cos(time * 0.7 + ashSeed[i]) * 0.9) * dt;
        if (ashPos[j + 1] < 0.3) ashPos[j + 1] = 46 + (ashSeed[i] % 18);
        if (ashPos[j] > 130) ashPos[j] = -34;
        if (ashPos[j + 2] > 115) ashPos[j + 2] = -28;
      }
      (ashGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Lava spit: rate by phase; blobs splash, stick, and cool black.
    const spitRate = phase === 'erupting' ? 170 : phase === 'warning' ? 26 : 5;
    spitAccum += spitRate * dt;
    while (spitAccum >= 1) {
      spitAccum -= 1;
      const i = spitCursor;
      spitCursor = (spitCursor + 1) % SPIT_COUNT;
      const a = Math.random() * Math.PI * 2;
      const spd = Math.random() * (phase === 'erupting' ? 8.5 : 3.5);
      spitPos[i * 3] = Math.cos(a) * 2.4;
      spitPos[i * 3 + 1] = CRATER_Y - 1.4;
      spitPos[i * 3 + 2] = Math.sin(a) * 2.4;
      spitVel[i * 3] = Math.cos(a) * spd;
      spitVel[i * 3 + 1] = (phase === 'erupting' ? 17 : 9) + Math.random() * 15;
      spitVel[i * 3 + 2] = Math.sin(a) * spd;
      spitLife[i] = 4.5;
      spitStuck[i] = 0;
    }
    for (let i = 0; i < SPIT_COUNT; i++) {
      if (spitLife[i] <= 0) continue;
      const j = i * 3;
      spitLife[i] -= dt;
      if (!spitStuck[i]) {
        spitVel[j + 1] -= 19 * dt;
        spitPos[j] += spitVel[j] * dt;
        spitPos[j + 1] += spitVel[j + 1] * dt;
        spitPos[j + 2] += spitVel[j + 2] * dt;
        const r = Math.hypot(spitPos[j], spitPos[j + 2]);
        const surfY = surfaceYAtRadius(r);
        if (spitVel[j + 1] < 0 && spitPos[j + 1] <= surfY + 0.15) {
          if (r <= CRATER_R * 0.95) {
            spitLife[i] = 0; // fell back into the lake
            spitPos[j + 1] = -50;
            continue;
          }
          spitStuck[i] = 1; // splashed onto the slope: stick and cool
          spitPos[j + 1] = surfY + 0.15;
          spitLife[i] = Math.min(spitLife[i], 2.6);
        }
      }
      const heat = spitStuck[i]
        ? Math.max(0, spitLife[i] / 2.6) * 0.85
        : 0.55 + Math.min(0.45, Math.max(0, spitVel[j + 1]) / 40);
      heatColor(heat, tmpCol);
      spitCol[j] = tmpCol.r;
      spitCol[j + 1] = tmpCol.g;
      spitCol[j + 2] = tmpCol.b;
      if (spitLife[i] <= 0) spitPos[j + 1] = -50;
    }
    (spitGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (spitGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    // Lava bombs: fewer, bigger, longer arcs, cooling where they land.
    if (phase === 'erupting') {
      bombAccum += 7 * dt;
      while (bombAccum >= 1) {
        bombAccum -= 1;
        const b = bombState[bombCursor];
        bombCursor = (bombCursor + 1) % BOMB_COUNT;
        const a = Math.random() * Math.PI * 2;
        const spd = 5 + Math.random() * 10;
        b.active = true;
        b.stuck = false;
        b.life = 7;
        b.x = Math.cos(a) * 2;
        b.y = CRATER_Y - 1;
        b.z = Math.sin(a) * 2;
        b.vx = Math.cos(a) * spd;
        b.vy = 20 + Math.random() * 13;
        b.vz = Math.sin(a) * spd;
      }
    }
    for (let i = 0; i < BOMB_COUNT; i++) {
      const b = bombState[i];
      if (!b.active) continue;
      b.life -= dt;
      if (!b.stuck) {
        b.vy -= 19 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        const r = Math.hypot(b.x, b.z);
        const surfY = surfaceYAtRadius(r);
        if (b.vy < 0 && b.y <= surfY + 0.4) {
          if (r <= CRATER_R * 0.95) {
            b.active = false;
          } else {
            b.stuck = true;
            b.y = surfY + 0.4;
            b.life = Math.min(b.life, 5);
          }
        }
      }
      if (b.life <= 0) b.active = false;
      bombDummy.position.set(b.x, b.active ? b.y : -50, b.z);
      bombDummy.rotation.set(time * b.spin, time * b.spin * 0.7, 0);
      bombDummy.scale.setScalar(b.active ? 1 : 0.001);
      bombDummy.updateMatrix();
      bombs.setMatrixAt(i, bombDummy.matrix);
      const heat = b.stuck ? Math.max(0, b.life / 5) * 0.9 : 0.75;
      bombs.setColorAt(i, heatColor(heat, tmpCol));
    }
    bombs.instanceMatrix.needsUpdate = true;
    if (bombs.instanceColor) bombs.instanceColor.needsUpdate = true;
  };

  return { group, update };
}
