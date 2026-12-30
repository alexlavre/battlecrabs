import * as THREE from 'three';
import { PostFX } from './postfx';
import { createStylizedMaterial } from './toonMaterials';

interface CloudItem {
  group: THREE.Group;
  angle: number;
  radius: number;
  speed: number;
  y: number;
}

interface AmbientGullItem {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  angle: number;
  radius: number;
  speed: number;
  y: number;
  flapOffset: number;
}

export interface WorldEnvironment {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  update: (time: number, dt: number) => void;
  resize: () => void;
  /** Fog mutator: dense sea fog + shorter view distance. */
  setFoggy: (foggy: boolean) => void;
  /** Mobile quality tier (also used by late hybrid touch reveal). */
  setLowQuality: () => void;
  render: (dt: number, damage: number, aim: number) => void;
  setShadowFocus: (x: number, z: number, span: number) => void;
}

export function createWorldEnvironment(
  container: HTMLElement,
  options?: { lowQuality?: boolean }
): WorldEnvironment {
  const lowQuality = !!options?.lowQuality;
  const scene = new THREE.Scene();
  // Warm golden-hour coastal sea-mist fog for atmospheric depth!
  scene.fog = new THREE.FogExp2(0xd8ccb8, 0.0028);

  const camera = new THREE.PerspectiveCamera(
    56,
    window.innerWidth / window.innerHeight,
    0.15,
    620
  );

  const renderer = new THREE.WebGLRenderer({
    // PC: MSAA handled by the HDR post-processing buffer. Mobile tier
    // bypasses postfx entirely, so it takes cheap tile-GPU MSAA here.
    antialias: lowQuality,
    powerPreference: 'high-performance',
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, lowQuality ? 1.25 : 1.5)
  );
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  // --- Atmospheric Golden-Hour Coastal Lighting ---
  // (Ambient now mostly comes from the image-based sky environment below)
  const hemiLight = new THREE.HemisphereLight(0xa3d7eb, 0x866345, 0.55);
  scene.add(hemiLight);

  const sunDir = new THREE.Vector3(84, 46, 56);
  const sunOffset = sunDir.clone().normalize().multiplyScalar(120);
  const sunLight = new THREE.DirectionalLight(0xffe1b5, 2.6);
  sunLight.position.copy(sunOffset);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(lowQuality ? 1024 : 2048, lowQuality ? 1024 : 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 260;
  const shadowSpan = 88;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.00025;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Cool marine rim-fill from opposite sea horizon
  const fillLight = new THREE.DirectionalLight(0x52a6c7, 0.62);
  fillLight.position.set(-70, 26, -60);
  scene.add(fillLight);

  // --- Upgraded Rayleigh Atmospheric Golden-Hour Sky Shader + Cirrus Wisps ---
  const skyUniforms = {
    uTime: { value: 0 },
    uTopColor: { value: new THREE.Color(0x133e6b) },
    uMidColor: { value: new THREE.Color(0x3f91b3) },
    uHorizonWarm: { value: new THREE.Color(0xf7cca0) },
    uHorizonCool: { value: new THREE.Color(0xc9d7df) },
    uSunDir: { value: sunDir.clone().normalize() },
  };

  const skyGeo = new THREE.SphereGeometry(520, 40, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonWarm;
      uniform vec3 uHorizonCool;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        float sunDot = max(dot(dir, uSunDir), 0.0);

        // Directional golden sunset glow near sun azimuth, cooler marine sky opposite
        vec3 horizon = mix(uHorizonCool, uHorizonWarm, pow(sunDot * 0.5 + 0.5, 1.6));
        vec3 col = mix(horizon, uMidColor, smoothstep(0.0, 0.25, h));
        col = mix(col, uTopColor, smoothstep(0.22, 0.85, h));

        // Soft painted high-altitude cirrus wisps drifting slowly across the sky
        if (h > 0.06) {
          vec2 uv = dir.xz / (h + 0.22) * 1.45 + vec2(uTime * 0.008, -uTime * 0.004);
          float c1 = vnoise(uv * 2.1);
          float c2 = vnoise(uv * 4.7 + vec2(3.1, 1.7));
          float wisp = smoothstep(0.56, 0.84, c1 * 0.65 + c2 * 0.35) * smoothstep(0.06, 0.28, h) * (1.0 - smoothstep(0.65, 0.98, h));
          vec3 wispCol = mix(vec3(0.95, 0.93, 0.9), vec3(1.0, 0.84, 0.62), pow(sunDot, 2.0));
          col = mix(col, wispCol, wisp * 0.42);
        }

        // Mie atmospheric sun halo & crisp solar orb
        col += vec3(1.0, 0.68, 0.32) * pow(sunDot, 5.0) * 0.38;
        col += vec3(1.0, 0.92, 0.7) * pow(sunDot, 42.0) * 0.62;
        col = mix(col, vec3(4.2, 3.7, 3.0), smoothstep(0.9955, 0.998, sunDot));

        // Darker warm ground bounce below the horizon (used for image-based lighting)
        col = mix(col, vec3(0.2, 0.16, 0.11), smoothstep(0.0, -0.3, dir.y));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // --- Upgraded Gerstner Swell + Fresnel + Caustics + Sun-Glitter Ocean Shader ---
  const oceanGeo = new THREE.PlaneGeometry(920, 920, 210, 210);
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanUniforms = {
    uTime: { value: 0 },
    uShallowColor: { value: new THREE.Color(0x2eb3a8) },
    uMidColor: { value: new THREE.Color(0x115f80) },
    uDeepColor: { value: new THREE.Color(0x082644) },
    uSkyReflect: { value: new THREE.Color(0xd9e8ed) },
    uFoamColor: { value: new THREE.Color(0xf7f2e8) },
    uSunDir: { value: sunDir.clone().normalize() },
  };

  const oceanMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: oceanUniforms,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWave;
      varying vec3 vNormalApprox;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float d = length(wp.xz);
        float amp = mix(0.11, 0.52, smoothstep(56.0, 145.0, d));

        // 3 layered directional ocean swells with exact analytical normals
        float p1 = wp.x * 0.12 + wp.z * 0.05 + uTime * 1.55;
        float p2 = -wp.x * 0.07 + wp.z * 0.14 + uTime * 1.3;
        float p3 = (wp.x - wp.z) * 0.21 - uTime * 2.1;

        float h1 = sin(p1) * 0.55;
        float h2 = sin(p2) * 0.35;
        float h3 = sin(p3) * 0.22;
        float wave = (h1 + h2 + h3) * amp;
        wp.y += wave;

        // Gerstner-style horizontal pinch: crests sharpen and lean instead
        // of purely bobbing up/down (cheap: 2 cosines, no extra geometry).
        float pinch = amp * 0.55;
        wp.x += (0.92 * cos(p1) * 0.55 + -0.45 * cos(p2) * 0.35) * pinch;
        wp.z += (0.39 * cos(p1) * 0.55 + 0.89 * cos(p2) * 0.35) * pinch;

        float dHx = (cos(p1) * 0.55 * 0.12 + cos(p2) * 0.35 * -0.07 + cos(p3) * 0.22 * 0.21) * amp;
        float dHz = (cos(p1) * 0.55 * 0.05 + cos(p2) * 0.35 * 0.14 + cos(p3) * 0.22 * -0.21) * amp;
        vNormalApprox = normalize(vec3(-dHx, 1.0, -dHz));

        vWave = wave;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uMidColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyReflect;
      uniform vec3 uFoamColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      varying float vWave;
      varying vec3 vNormalApprox;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float coastRadius(float angle) {
        float diff = angle - 0.55;
        diff = mod(diff + 3.14159265, 6.2831853) - 3.14159265;
        return 64.0
          + 7.0 * sin(angle * 2.0 + 0.6)
          + 4.6 * cos(angle * 3.0 - 0.8)
          + 2.8 * sin(angle * 5.0 + 1.4)
          - 5.0 * exp(-diff * diff * 3.5);
      }

      void main() {
        float dist = length(vWorldPos.xz);
        float angle = atan(vWorldPos.z, vWorldPos.x);
        float coastR = coastRadius(angle);
        float shoreDist = dist - coastR;

        // Two-octave micro-ripple normal detail (fine chop + broader swell
        // facets) so sun glints break up instead of smearing.
        float rx = sin(vWorldPos.x * 0.95 + uTime * 2.3) * cos(vWorldPos.z * 0.85 - uTime * 1.8) * 0.11
                 + sin(vWorldPos.x * 2.6 - uTime * 3.4 + vWorldPos.z * 1.7) * 0.045;
        float rz = cos(vWorldPos.x * 0.82 - uTime * 1.9) * sin(vWorldPos.z * 1.05 + uTime * 2.1) * 0.11
                 + cos(vWorldPos.z * 2.9 + uTime * 3.1 - vWorldPos.x * 1.4) * 0.045;
        vec3 N = normalize(vNormalApprox + vec3(rx, 0.0, rz));

        // Animated foam breakup noise, reused by whitecaps + surf bands.
        float foamNoise = vnoise(vWorldPos.xz * 0.55 + vec2(uTime * 0.22, -uTime * 0.17)) * 0.65
                        + vnoise(vWorldPos.xz * 1.7 - vec2(uTime * 0.35, uTime * 0.28)) * 0.35;
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Depth-based color transition + turquoise subsurface wave-crest glow!
        float t1 = smoothstep(1.0, 22.0, shoreDist);
        float t2 = smoothstep(22.0, 100.0, shoreDist);
        vec3 waterCol = mix(uShallowColor, uMidColor, smoothstep(0.0, 1.0, t1));
        waterCol = mix(waterCol, uDeepColor, t2);

        float sss = pow(max(dot(V, -uSunDir + N * 0.5), 0.0), 3.0) * max(0.0, vWave + 0.22);
        waterCol += vec3(0.14, 0.56, 0.52) * sss * 0.65;

        // Sunlit shallow caustic shimmer near the sandy cove!
        float shallowMask = 1.0 - smoothstep(-1.0, 16.0, shoreDist);
        float cA = sin(vWorldPos.x * 1.3 + uTime * 1.8 + sin(vWorldPos.z * 1.1 - uTime * 1.4));
        float cB = cos(vWorldPos.z * 1.4 - uTime * 1.5 + cos(vWorldPos.x * 1.2 + uTime * 1.6));
        float caustics = pow(max(0.0, cA * cB), 2.5);
        waterCol += vec3(0.45, 0.88, 0.78) * caustics * shallowMask * 0.35;

        // Physical Schlick Fresnel sky reflection on glancing angles
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
        vec3 reflCol = mix(uSkyReflect, vec3(1.0, 0.84, 0.62), pow(max(dot(reflect(-V, N), uSunDir), 0.0), 3.0));
        waterCol = mix(waterCol, reflCol, clamp(fresnel * 0.5, 0.0, 0.5));

        // Sharp golden-hour sun sparkle glitter trail across the ocean!
        vec3 H = normalize(uSunDir + V);
        float specTight = pow(max(dot(N, H), 0.0), 140.0);
        float specBroad = pow(max(dot(N, H), 0.0), 22.0);
        waterCol += vec3(1.0, 0.92, 0.7) * specTight * 3.4;
        waterCol += vec3(1.0, 0.78, 0.45) * specBroad * 0.28;

        // Subtle wind-swept open-water whitecaps
        float p1 = sin(vWorldPos.x * 0.25 + uTime * 1.2 + sin(vWorldPos.z * 0.21 + uTime));
        float p2 = cos(vWorldPos.z * 0.24 - uTime * 1.05 + cos(vWorldPos.x * 0.18));
        float crest = smoothstep(0.74, 0.9, (p1 * p2) * 0.5 + 0.5 + vWave * 0.48 + (foamNoise - 0.5) * 0.34);
        waterCol = mix(waterCol, uFoamColor, crest * 0.3);

        // Multi-band organic lapping surf foam against the island shore
        float wavePush = sin(uTime * 1.9 + angle * 3.0) * 1.35 + cos(uTime * 1.2 - angle * 5.0) * 0.45;
        float foamBreak = sin(angle * 28.0 + uTime * 2.2) * 0.35;
        float lace = (foamNoise - 0.5) * 1.7; // ragged, organic foam edges
        float foam1 = 1.0 - smoothstep(0.0, 1.85, abs(shoreDist - (0.95 + wavePush * 0.55 + foamBreak + lace)));
        float foam2 = 1.0 - smoothstep(0.0, 1.35, abs(shoreDist - (5.6 + wavePush - foamBreak + lace * 0.7)));
        float innerFoam = smoothstep(2.4, -0.5, shoreDist) * (0.55 + foamNoise * 0.65);
        float totalFoam = clamp(max(max(foam1 * 0.92, foam2 * 0.46), innerFoam * 0.66), 0.0, 1.0);
        waterCol = mix(waterCol, uFoamColor, smoothstep(0.28, 0.6, totalFoam) * 0.88);

        float alpha = mix(0.58, 0.98, smoothstep(-1.0, 14.0, shoreDist));
        alpha = max(alpha, smoothstep(0.3, 0.6, totalFoam) * 0.95);

        // Warm golden horizon haze blend
        float fogFactor = smoothstep(145.0, 420.0, dist);
        waterCol = mix(waterCol, vec3(0.686, 0.604, 0.479), fogFactor);

        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = 0;
  // Render order 1 — strictly BEFORE chatboxes (10) and HP bars (11) to fix ocean-chatbox overlay bug!
  oceanMesh.renderOrder = 1;
  scene.add(oceanMesh);

  // --- Sculpted Golden-Hour Horizon Clouds ---
  const clouds: CloudItem[] = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xfaf0df,
    emissive: 0xd9a679,
    emissiveIntensity: 0.16,
    roughness: 0.95,
  });
  const puffGeo = new THREE.DodecahedronGeometry(1, 1);

  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let j = 0; j < puffs; j++) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      const sx = 7.5 + ((i * 7 + j * 3) % 6);
      const sy = 2.4 + ((i + j) % 3) * 0.85;
      const sz = 5.2 + ((i * 3 + j * 5) % 4);
      m.scale.set(sx, sy, sz);
      m.position.set((j - puffs * 0.5) * 5.8, (j % 2) * 1.2, ((j * 2) % 3 - 1) * 1.8);
      g.add(m);
    }
    const radius = 135 + (i % 5) * 38;
    const angle = (i / 16) * Math.PI * 2;
    const y = 44 + (i % 4) * 11;
    g.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    scene.add(g);
    clouds.push({
      group: g,
      angle,
      radius,
      speed: 0.009 + (i % 4) * 0.003,
      y,
    });
  }

  // --- Distant High-Altitude Ambient Seagulls ---
  const seagulls: AmbientGullItem[] = [];
  const gullWhite = createStylizedMaterial(0xede8df, { roughness: 0.85 });
  const gullTip = createStylizedMaterial(0x3a3f46, { roughness: 0.85 });
  const bodyGeo = new THREE.ConeGeometry(0.18, 0.95, 6);
  bodyGeo.rotateX(Math.PI / 2);
  const wingGeo = new THREE.BoxGeometry(1.05, 0.05, 0.28);
  wingGeo.translate(0.5, 0, 0);
  const wingGeoL = new THREE.BoxGeometry(1.05, 0.05, 0.28);
  wingGeoL.translate(-0.5, 0, 0);

  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, gullWhite);
    const leftWing = new THREE.Mesh(wingGeoL, i % 2 === 0 ? gullWhite : gullTip);
    const rightWing = new THREE.Mesh(wingGeo, i % 2 === 0 ? gullWhite : gullTip);
    g.add(body, leftWing, rightWing);
    g.scale.setScalar(1.1 + (i % 3) * 0.2);

    scene.add(g);
    seagulls.push({
      group: g,
      leftWing,
      rightWing,
      angle: (i / 6) * Math.PI * 2,
      radius: 34 + (i % 4) * 15,
      speed: 0.18 + (i % 3) * 0.05,
      y: 23 + (i % 4) * 4.5,
      flapOffset: i * 1.3,
    });
  }

  // --- Floating Sunlit Golden Sea-Spray Motes ---
  const moteCount = 120;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 68;
    motePositions[i * 3] = Math.cos(a) * r;
    motePositions[i * 3 + 1] = 1.2 + Math.random() * 9;
    motePositions[i * 3 + 2] = Math.sin(a) * r;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    color: 0xffe4b3,
    size: 0.16,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  scene.add(motes);

  const update = (time: number, dt: number) => {
    oceanUniforms.uTime.value = time;
    skyUniforms.uTime.value = time;

    motes.rotation.y = time * 0.015;

    for (const c of clouds) {
      c.angle += c.speed * dt;
      c.group.position.set(
        Math.cos(c.angle) * c.radius,
        c.y + Math.sin(time * 0.35 + c.angle) * 0.5,
        Math.sin(c.angle) * c.radius
      );
      c.group.lookAt(0, c.y, 0);
    }

    for (const gull of seagulls) {
      gull.angle += gull.speed * dt;
      const gx = Math.cos(gull.angle) * gull.radius;
      const gz = Math.sin(gull.angle) * gull.radius;
      const gy = gull.y + Math.sin(time * 1.3 + gull.flapOffset) * 1.2;
      gull.group.position.set(gx, gy, gz);
      gull.group.rotation.y = -gull.angle;
      const flap = Math.sin(time * 6.8 + gull.flapOffset) * 0.45;
      gull.leftWing.rotation.z = -flap;
      gull.rightWing.rotation.z = flap;
    }
  };

  const resize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    postfx?.setSize(window.innerWidth, window.innerHeight);
  };

  const setFoggy = (foggy: boolean): void => {
    const fog = scene.fog as THREE.FogExp2;
    fog.density = foggy ? 0.016 : 0.0028;
    fog.color.setHex(foggy ? 0xcfd8dc : 0xd8ccb8);
    camera.far = foggy ? 190 : 620;
    camera.updateProjectionMatrix();
  };

  // --- Image-based lighting from the golden-hour sky (soft ambient + PBR reflections) ---
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24), skyMat));
  const envRT = pmrem.fromScene(envScene, 0.035, 0.1, 60);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.9;
  pmrem.dispose();

  // --- Cinematic post-processing (HDR bloom, ACES, grade, vignette, grain) ---
  // Mobile tier never allocates the HDR composer/bloom buffers. (The
  // engine render path already draws direct; this just avoids the
  // allocation + MSAA render target on phones.)
  const postfx = lowQuality ? null : new PostFX(renderer, scene, camera);

  const render = (dt: number, damage: number, aim: number) => {
    if (postfx) postfx.render(dt, damage, aim);
    else renderer.render(scene, camera);
  };

  const setLowQuality = (): void => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    if (sunLight.shadow.mapSize.x !== 1024) {
      sunLight.shadow.mapSize.set(1024, 1024);
      // Force shadow map reallocation at the smaller size.
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }
    resize();
  };

  /**
   * Keeps a tight, crisp shadow frustum centered on the player (texel-snapped to avoid shimmer).
   */
  const setShadowFocus = (x: number, z: number, span: number) => {
    const cam = sunLight.shadow.camera;
    if (cam.right !== span) {
      cam.left = -span;
      cam.right = span;
      cam.top = span;
      cam.bottom = -span;
      cam.updateProjectionMatrix();
    }
    const texel = (span * 2) / sunLight.shadow.mapSize.x;
    const sx = Math.round(x / texel) * texel;
    const sz = Math.round(z / texel) * texel;
    sunLight.position.set(sx + sunOffset.x, sunOffset.y, sz + sunOffset.z);
    sunLight.target.position.set(sx, 0, sz);
    sunLight.target.updateMatrixWorld();
  };

  return { scene, renderer, camera, update, resize, setFoggy, setLowQuality, render, setShadowFocus };
}
