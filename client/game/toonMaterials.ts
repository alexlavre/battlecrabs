import * as THREE from 'three';

let cachedSandTex: THREE.CanvasTexture | null = null;
let cachedWoodTex: THREE.CanvasTexture | null = null;
let cachedShellTex: THREE.CanvasTexture | null = null;
let cachedRockTex: THREE.CanvasTexture | null = null;

/**
 * Procedural wind-rippled beach sand texture (gives organic coastal grain instead of flat plastic).
 */
export function getSandTexture(): THREE.CanvasTexture {
  if (cachedSandTex) return cachedSandTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e7d5b4';
  ctx.fillRect(0, 0, 256, 256);

  // Wind-blown sand ripples
  for (let y = 0; y < 256; y += 6) {
    const shade = 220 + Math.round(Math.sin(y * 0.25) * 14);
    ctx.fillStyle = `rgba(${shade}, ${shade - 18}, ${shade - 45}, 0.22)`;
    ctx.fillRect(0, y, 256, 3);
  }
  // Fine coastal mineral speckles
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(92, 68, 42, 0.14)' : 'rgba(255, 248, 232, 0.18)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(28, 28);
  cachedSandTex = tex;
  return tex;
}

/**
 * Weathered salt-bleached ship plank texture.
 */
export function getWoodTexture(): THREE.CanvasTexture {
  if (cachedWoodTex) return cachedWoodTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c9b8a3';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = 'rgba(30, 18, 12, 0.28)';
    ctx.fillRect(0, y, 256, 2);
    for (let g = 0; g < 18; g++) {
      ctx.fillStyle = `rgba(60, 38, 22, ${0.06 + Math.random() * 0.1})`;
      ctx.fillRect(0, y + 3 + Math.random() * 26, 256, 1.5);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  cachedWoodTex = tex;
  return tex;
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
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9aa1a4';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 3 + Math.random() * 14;
    const h = 2 + Math.random() * 6;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(30, 35, 42, 0.14)' : 'rgba(230, 224, 210, 0.1)';
    ctx.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cachedRockTex = tex;
  return tex;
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
