import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Final display-space grade: split-toning, gentle S-curve, vignette, lens chromatic
 * aberration, film grain, plus injury (desaturate / red / blur) and ADS focus vignette.
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uVignette: { value: 0.3 },
    uDamage: { value: 0 },
    uAim: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uVignette;
    uniform float uDamage;
    uniform float uAim;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);

      // Subtle lens chromatic aberration toward the edges (stronger when injured)
      float ca = (0.0035 + uDamage * 0.02) * r2;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ca).b;

      // Injury edge blur
      if (uDamage > 0.01) {
        vec2 px = (1.5 + uDamage * 3.0) / uResolution;
        vec3 blur = (
          texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb +
          texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb +
          texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb +
          texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb
        ) * 0.25;
        col = mix(col, blur, uDamage * 0.6 * smoothstep(0.01, 0.2, r2));
      }

      col = clamp(col, 0.0, 1.0);

      // Split-toning: cool teal shadows, warm golden highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.93, 0.99, 1.05);
      vec3 highTint = vec3(1.04, 1.0, 0.93);
      col *= mix(shadowTint, highTint, smoothstep(0.12, 0.82, luma));

      // Gentle filmic S-curve + saturation (drains when injured)
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
      luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.1 - uDamage * 0.6);

      // Injury red tint
      col = mix(col, col * vec3(1.18, 0.7, 0.68), uDamage * 0.45);

      // Aspect-correct vignette (tightens while aiming down sights)
      float d = length(c * vec2(uResolution.x / uResolution.y, 1.0));
      float vig = smoothstep(1.1, 0.32, d * (1.0 + uAim * 0.22));
      col *= mix(1.0 - (uVignette + uAim * 0.22 + uDamage * 0.3), 1.0, vig);

      // Fine animated film grain
      col += (hash(uv * uResolution + fract(uTime * 7.31) * 113.0) - 0.5) * 0.022;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostFX {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly renderer: THREE.WebGLRenderer;
  private time = 0;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());

    // HDR + 4x MSAA scene buffer so bloom picks up sun glints & muzzle flashes
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: 4,
    });

    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.5, // strength
      0.6, // radius
      0.96 // threshold (only HDR highlights bloom)
    );
    this.composer.addPass(this.bloom);

    // Tone mapping (ACES) + sRGB conversion
    this.composer.addPass(new OutputPass());

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    this.setSize(window.innerWidth, window.innerHeight);
  }

  public setSize(width: number, height: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    const pr = this.renderer.getPixelRatio();
    (this.grade.uniforms.uResolution.value as THREE.Vector2).set(width * pr, height * pr);
  }

  public render(dt: number, damage: number, aim: number): void {
    this.time += dt;
    this.grade.uniforms.uTime.value = this.time;
    this.grade.uniforms.uDamage.value = damage;
    this.grade.uniforms.uAim.value = aim;
    this.composer.render(dt);
  }
}
