import * as THREE from 'three';

let cachedSandTex: THREE.CanvasTexture | null = null;
let cachedWoodTex: THREE.CanvasTexture | null = null;
let cachedShellTex: THREE.CanvasTexture | null = null;
let cachedRockTex: THREE.CanvasTexture | null = null;
let cachedGrassTex: THREE.CanvasTexture | null = null;
let cachedLeafTex: THREE.CanvasTexture | null = null;
let cachedBarkTex: THREE.CanvasTexture | null = null;

// --- Procedural texture helpers (seeded, so every client paints the same island) ---
function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value-noise fbm in [0,1]; wraps at the canvas edge to hide tiling. */
function makeFbm(seed: number, cells: number): (x: number, y: number) => number {
  const rand = seededRng(seed);
  const grid = new Float32Array(cells * cells);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const at = (ix: number, iy: number) =>
    grid[(((iy % cells) + cells) % cells) * cells + (((ix % cells) + cells) % cells)];
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  return (x, y) => {
    // x,y in [0,1) tile space; 4 octaves, each wrapping.
    let v = 0, amp = 0.55, f = cells;
    for (let o = 0; o < 4; o++) {
      v += amp * noise(x * f, y * f);
      amp *= 0.55; f *= 2;
    }
    return Math.min(1, v);
  };
}

function finishTexture(c: HTMLCanvasElement, repeat: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function paintFbmBase(
  ctx: CanvasRenderingContext2D, size: number, seed: number,
  lo: [number, number, number], hi: [number, number, number], cells = 6
): (x: number, y: number) => number {
  const fbm = makeFbm(seed, cells);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / size, y / size);
      const i = (y * size + x) * 4;
      img.data[i] = lo[0] + (hi[0] - lo[0]) * n;
      img.data[i + 1] = lo[1] + (hi[1] - lo[1]) * n;
      img.data[i + 2] = lo[2] + (hi[2] - lo[2]) * n;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return fbm;
}


/**
 * Procedural wind-rippled beach sand texture (gives organic coastal grain instead of flat plastic).
 */
export function getSandTexture(): THREE.CanvasTexture {
  if (cachedSandTex) return cachedSandTex;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d')!;
  const rand = seededRng(1337);
  // Layered fbm dune patches (pale gold <-> warm tan), then wind ripples
  // warped by the same noise so they meander instead of striping.
  const fbm = paintFbmBase(ctx, S, 41, [206, 176, 128], [242, 224, 182], 5);
  for (let y = 0; y < S; y += 3) {
    for (let x = 0; x < S; x += 8) {
      const warp = fbm(x / S, y / S) * 26;
      const ripple = Math.sin((y + warp) * 0.32 + Math.sin(x * 0.012) * 2.2);
      if (ripple > 0.55) {
        ctx.fillStyle = `rgba(255,248,226,${(ripple - 0.55) * 0.34})`;
        ctx.fillRect(x, y, 8, 2);
      } else if (ripple < -0.62) {
        ctx.fillStyle = `rgba(146,112,70,${(-ripple - 0.62) * 0.4})`;
        ctx.fillRect(x, y, 8, 2);
      }
    }
  }
  // Dense mineral grain: quartz sparkle, dark basalt flecks, shell chips.
  for (let i = 0; i < 15000; i++) {
    const x = rand() * S, y = rand() * S, r = rand();
    ctx.fillStyle = r > 0.72 ? 'rgba(255,250,236,0.5)' : r > 0.4 ? 'rgba(120,92,58,0.28)' : 'rgba(70,52,34,0.3)';
    ctx.fillRect(x, y, r > 0.9 ? 2.4 : 1.4, 1.4);
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(250,238,220,0.55)' : 'rgba(214,178,150,0.5)';
    ctx.beginPath();
    ctx.ellipse(rand() * S, rand() * S, 1.5 + rand() * 3, 1 + rand() * 1.8, rand() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  cachedSandTex = finishTexture(c, 30);
  return cachedSandTex;
}

/**
 * Lush island grass: fbm meadow patches + thousands of individual blade
 * strokes with sunlit tips and a few dry/dirt patches. Blended onto the
 * terrain above the dune line and reused on grass tufts.
 */
export function getGrassTexture(): THREE.CanvasTexture {
  if (cachedGrassTex) return cachedGrassTex;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d')!;
  const rand = seededRng(90210);
  const fbm = paintFbmBase(ctx, S, 77, [38, 74, 34], [96, 140, 62], 6);
  // Dry sun-bleached + bare-earth patches where the noise runs high.
  for (let i = 0; i < 900; i++) {
    const x = rand() * S, y = rand() * S;
    const n = fbm(x / S, y / S);
    if (n > 0.72) {
      ctx.fillStyle = n > 0.86 ? 'rgba(146,118,74,0.35)' : 'rgba(168,164,92,0.3)';
      ctx.beginPath();
      ctx.ellipse(x, y, 4 + rand() * 14, 3 + rand() * 8, rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Individual blades: short curved strokes, dark base to bright tip.
  const bladeCols = ['#2e5c2a', '#3f7a34', '#579c42', '#79b657', '#a4c86a'];
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 9000; i++) {
    const x = rand() * S, y = rand() * S;
    const len = 5 + rand() * 11;
    const lean = (rand() - 0.5) * 7;
    ctx.strokeStyle = bladeCols[Math.floor(rand() * bladeCols.length)];
    ctx.globalAlpha = 0.5 + rand() * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + lean * 0.4, y - len * 0.6, x + lean, y - len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  cachedGrassTex = finishTexture(c, 1);
  return cachedGrassTex;
}

/**
 * Palm-frond / fern leaf texture with alpha-cut leaflets: central rib,
 * diagonal leaflet stripes with transparent slits between them, gradient
 * from deep green base to sunlit tip. Use with alphaTest ~0.45.
 */
export function getLeafTexture(): THREE.CanvasTexture {
  if (cachedLeafTex) return cachedLeafTex;
  const W = 256, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  const rand = seededRng(555);
  ctx.clearRect(0, 0, W, H);
  // Leaflets: tapered quads angled toward the tip (v=1 top of canvas is
  // frond tip after PlaneGeometry UVs), gaps left transparent.
  for (let i = 0; i < 46; i++) {
    const t = i / 46; // 0 base -> 1 tip
    const y = H - t * H;
    const len = W * 0.48 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.62 + 0.25);
    const droop = 26 + t * 30;
    for (const side of [-1, 1]) {
      const g = ctx.createLinearGradient(W / 2, y, W / 2 + side * len, y - droop);
      const l = 26 + t * 22 + rand() * 8;
      g.addColorStop(0, `hsl(${118 + rand() * 14}, 42%, ${l * 0.62}%)`);
      g.addColorStop(1, `hsl(${104 + rand() * 16}, 48%, ${l}%)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(W / 2, y);
      ctx.lineTo(W / 2 + side * len, y - droop);
      ctx.lineTo(W / 2 + side * len * 0.96, y - droop + 7);
      ctx.lineTo(W / 2, y + 8);
      ctx.closePath();
      ctx.fill();
    }
  }
  // Central rib.
  const rib = ctx.createLinearGradient(0, H, 0, 0);
  rib.addColorStop(0, '#5d6b34');
  rib.addColorStop(1, '#8fa653');
  ctx.fillStyle = rib;
  ctx.fillRect(W / 2 - 3, 0, 6, H);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedLeafTex = tex;
  return tex;
}

/**
 * Palm trunk bark: horizontal growth rings, vertical fibre grain, cracks
 * and knots. Also usable as its own bump map.
 */
export function getBarkTexture(): THREE.CanvasTexture {
  if (cachedBarkTex) return cachedBarkTex;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d')!;
  const rand = seededRng(4242);
  const fbm = paintFbmBase(ctx, S, 99, [86, 60, 38], [146, 108, 70], 7);
  // Growth rings (trunk segments are short cylinders; rings read as palm).
  for (let y = 0; y < S; y += 34) {
    const wob = fbm(0.5, y / S) * 10;
    ctx.fillStyle = 'rgba(52,34,20,0.55)';
    ctx.fillRect(0, y + wob, S, 5);
    ctx.fillStyle = 'rgba(226,196,150,0.28)';
    ctx.fillRect(0, y + wob + 5, S, 3);
  }
  // Vertical fibres.
  for (let i = 0; i < 2600; i++) {
    const x = rand() * S, y = rand() * S, len = 14 + rand() * 46;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(60,40,24,0.4)' : 'rgba(210,176,128,0.32)';
    ctx.lineWidth = 1 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 6, y + len);
    ctx.stroke();
  }
  // Knots + deep cracks.
  for (let i = 0; i < 26; i++) {
    const x = rand() * S, y = rand() * S;
    ctx.strokeStyle = 'rgba(44,28,16,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + rand() * 7, 6 + rand() * 10, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  cachedBarkTex = finishTexture(c, 2);
  return cachedBarkTex;
}

/**
 * Weathered salt-bleached ship plank texture.
 */
export function getWoodTexture(): THREE.CanvasTexture {
  if (cachedWoodTex) return cachedWoodTex;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d')!;
  const rand = seededRng(777);
  const fbm = paintFbmBase(ctx, S, 31, [150, 122, 94], [204, 182, 152], 5);
  const plankH = S / 6;
  for (let p = 0; p < 6; p++) {
    const y0 = p * plankH;
    // Per-plank tint so boards read individually.
    ctx.fillStyle = `rgba(${90 + rand() * 60},${64 + rand() * 40},${38 + rand() * 26},0.18)`;
    ctx.fillRect(0, y0, S, plankH);
    // Long grain lines warped by noise.
    for (let gLine = 0; gLine < 26; gLine++) {
      const gy = y0 + 4 + rand() * (plankH - 8);
      ctx.strokeStyle = rand() > 0.45 ? 'rgba(84,58,36,0.35)' : 'rgba(238,222,196,0.3)';
      ctx.lineWidth = 1 + rand() * 1.8;
      ctx.beginPath();
      for (let x = 0; x <= S; x += 32) {
        const yy = gy + (fbm(x / S, gy / S) - 0.5) * 7;
        if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    // Knot per plank or two.
    for (let k = 0; k < 2; k++) {
      if (rand() < 0.35) continue;
      const kx = rand() * S, ky = y0 + plankH * (0.3 + rand() * 0.4);
      for (let r = 9; r > 1; r -= 2.4) {
        ctx.strokeStyle = 'rgba(70,46,28,0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(kx, ky, r * 1.5, r, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(34,22,14,0.65)';
    ctx.fillRect(0, y0, S, 3);
    ctx.fillStyle = 'rgba(240,226,200,0.35)';
    ctx.fillRect(0, y0 + 3, S, 2);
  }
  cachedWoodTex = finishTexture(c, 2);
  return cachedWoodTex;
}

/**
 * Mottled volcanic-crimson chitin shell texture for distinctive stylized island crabs.
 */
export function getShellTexture(): THREE.CanvasTexture {
  if (cachedShellTex) return cachedShellTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 110, 18, 128, 128, 130);
  grad.addColorStop(0, '#c8472e');
  grad.addColorStop(0.55, '#9d2d20');
  grad.addColorStop(1, '#5d1914');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle organic chitin speckles & ridge mottling
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 1.5 + Math.random() * 5.5;
    ctx.fillStyle =
      Math.random() > 0.45 ? 'rgba(240, 152, 92, 0.16)' : 'rgba(42, 10, 8, 0.2)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  cachedShellTex = tex;
  return tex;
}

/**
 * Textured volcanic basalt stone grain.
 */
export function getRockTexture(): THREE.CanvasTexture {
  if (cachedRockTex) return cachedRockTex;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d')!;
  const rand = seededRng(2024);
  const fbm = paintFbmBase(ctx, S, 63, [86, 92, 98], [168, 166, 156], 6);
  // Sedimentary strata bands, warped so they undulate like real rock.
  for (let y = 0; y < S; y += 4) {
    for (let x = 0; x < S; x += 16) {
      const warp = fbm(x / S, y / S) * 44;
      const band = Math.sin((y + warp) * 0.055) * 0.5 + Math.sin((y + warp) * 0.013) * 0.5;
      if (band > 0.42) {
        ctx.fillStyle = `rgba(226,218,198,${(band - 0.42) * 0.5})`;
        ctx.fillRect(x, y, 16, 4);
      } else if (band < -0.5) {
        ctx.fillStyle = `rgba(38,44,52,${(-band - 0.5) * 0.55})`;
        ctx.fillRect(x, y, 16, 4);
      }
    }
  }
  // Fracture cracks: jagged dark polylines with a lit edge.
  for (let i = 0; i < 34; i++) {
    let x = rand() * S, y = rand() * S;
    const steps = 5 + Math.floor(rand() * 8);
    ctx.strokeStyle = 'rgba(26,30,36,0.65)';
    ctx.lineWidth = 1.4 + rand() * 1.6;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let st = 0; st < steps; st++) {
      x += (rand() - 0.5) * 52; y += rand() * 34;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Mineral speckle + lichen/moss tint patches.
  for (let i = 0; i < 7000; i++) {
    const r = rand();
    ctx.fillStyle = r > 0.6 ? 'rgba(238,232,216,0.35)' : 'rgba(30,36,42,0.32)';
    ctx.fillRect(rand() * S, rand() * S, 1.6, 1.6);
  }
  for (let i = 0; i < 240; i++) {
    const x = rand() * S, y = rand() * S;
    if (fbm(x / S, y / S) > 0.62) {
      ctx.fillStyle = 'rgba(86,116,62,0.32)';
      ctx.beginPath();
      ctx.ellipse(x, y, 3 + rand() * 11, 2 + rand() * 6, rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  cachedRockTex = finishTexture(c, 2);
  return cachedRockTex;
}

/**
 * Painterly stylized coastal PBR material — richer, more atmospheric & unique than flat primary toon plastic.
 */
export function createStylizedMaterial(
  color: THREE.ColorRepresentation,
  options: Partial<THREE.MeshStandardMaterialParameters> = {},
  rimIntensity = 0
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.78,
    metalness: 0.05,
    flatShading: false,
    ...options,
  });

  if (rimIntensity > 0) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = { value: new THREE.Color(0xffdfa8) };
      shader.uniforms.uRimStrength = { value: rimIntensity };
      shader.fragmentShader =
        `uniform vec3 uRimColor;\nuniform float uRimStrength;\n` +
        shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          `
            vec3 rimView = normalize(vViewPosition);
            float fresnel = pow(1.0 - max(dot(normalize(normal), rimView), 0.0), 3.0);
            gl_FragColor.rgb += uRimColor * fresnel * uRimStrength;
            #include <dithering_fragment>
          `
        );
    };
  }

  return mat;
}

// Keep alias for compatibility across modules
export const createToonMaterial = createStylizedMaterial;

let sharedRimOutlineMat: THREE.MeshBasicMaterial | null = null;

export function getOutlineMaterial(): THREE.MeshBasicMaterial {
  if (sharedRimOutlineMat) return sharedRimOutlineMat;
  sharedRimOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x1d110d,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.55,
  });
  return sharedRimOutlineMat;
}

/**
 * Subtle graphic-novel silhouette ink edge (refined & much less childish than thick black outlines).
 */
export function addToonOutline(mesh: THREE.Mesh, thickness = 1.045): THREE.Mesh {
  const outline = new THREE.Mesh(mesh.geometry, getOutlineMaterial());
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return outline;
}
