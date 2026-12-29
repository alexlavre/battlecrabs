import * as THREE from 'three';
import { createStylizedMaterial } from './toonMaterials';

/**
 * Procedural toon parrot: the island's snitch. Perches on palms/rocks/
 * the shipwreck mast, flies between perches, and mobs gun-exposed
 * players, orbiting and squawking "SQUAWK! GUN! GUN!" until the gun
 * is hidden. Four color variants.
 */

const PALETTES = [
  { body: 0x2fae4e, wing: 0x1d7a9e, tail: 0xe33b3b, crest: 0xf2c230 }, // scarlet-macaw-ish green
  { body: 0xe33b3b, wing: 0x2456c8, tail: 0xf2c230, crest: 0x2fae4e }, // scarlet macaw
  { body: 0x2456c8, wing: 0xf2c230, tail: 0x2fae4e, crest: 0xe33b3b }, // blue-and-gold
  { body: 0x8a4fc9, wing: 0x2fae9e, tail: 0xe56aa7, crest: 0xf2c230 }, // violet
] as const;

const beakMat = createStylizedMaterial(0xe8dcc4, { roughness: 0.45 });
const beakTipMat = createStylizedMaterial(0x3a3f47, { roughness: 0.45 });
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x14100c });
const faceMat = createStylizedMaterial(0xf6efdd, { roughness: 0.7 });
const footMat = createStylizedMaterial(0x6b5a44, { roughness: 0.8 });

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class ParrotVisual {
  public readonly root = new THREE.Group();
  private readonly bird = new THREE.Group();
  private readonly leftWing = new THREE.Group();
  private readonly rightWing = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly tailGroup = new THREE.Group();
  private squawkSprite: THREE.Sprite | null = null;
  private squawkText = '';

  public targetX = 0;
  public targetY = 10;
  public targetZ = 0;
  public targetRotY = 0;
  public state: 'perched' | 'flying' | 'mobbing' = 'perched';
  public squawking = false;

  private phase = Math.random() * Math.PI * 2;

  constructor(colorIdx: number) {
    const pal = PALETTES[Math.abs(colorIdx) % PALETTES.length];
    const bodyMat = createStylizedMaterial(pal.body, { roughness: 0.65 });
    const wingMat = createStylizedMaterial(pal.wing, { roughness: 0.65 });
    const tailMat = createStylizedMaterial(pal.tail, { roughness: 0.65 });
    const crestMat = createStylizedMaterial(pal.crest, { roughness: 0.6 });

    // Plump body, tilted upright when perched (bird group pitches by state).
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), bodyMat);
    body.scale.set(0.92, 1.05, 1.25);
    body.castShadow = true;
    this.bird.add(body);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.27, 10, 8), crestMat);
    belly.scale.set(0.8, 0.95, 1.05);
    belly.position.set(0, -0.1, 0.14);
    this.bird.add(belly);

    // Head with white face patch, hooked beak, crest feathers.
    this.headGroup.position.set(0, 0.42, 0.34);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), bodyMat);
    head.castShadow = true;
    this.headGroup.add(head);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), faceMat);
    face.scale.set(0.92, 0.95, 0.72);
    face.position.set(0, -0.02, 0.1);
    this.headGroup.add(face);
    // Hooked upper beak: cone angled down + dark tip.
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.34, 8), beakMat);
    beak.rotation.x = Math.PI / 2 + 0.55;
    beak.position.set(0, 0.02, 0.3);
    const beakTip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 7), beakTipMat);
    beakTip.rotation.x = Math.PI + 0.35;
    beakTip.position.set(0, -0.13, 0.38);
    const lowerBeak = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.18, 7), beakTipMat);
    lowerBeak.rotation.x = Math.PI / 2 + 0.2;
    lowerBeak.position.set(0, -0.16, 0.26);
    this.headGroup.add(beak, beakTip, lowerBeak);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 7, 6), eyeMat);
      eye.position.set(side * 0.15, 0.08, 0.17);
      this.headGroup.add(eye);
    }
    for (let i = 0; i < 3; i++) {
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34, 6), crestMat);
      crest.position.set((i - 1) * 0.09, 0.3, -0.05 - Math.abs(i - 1) * 0.04);
      crest.rotation.x = -0.55;
      crest.rotation.z = (i - 1) * 0.3;
      this.headGroup.add(crest);
    }
    this.bird.add(this.headGroup);

    // Long tail feathers fanning behind/below.
    this.tailGroup.position.set(0, -0.18, -0.38);
    for (let i = 0; i < 3; i++) {
      const feather = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.035, 0.95), i === 1 ? tailMat : wingMat);
      feather.position.set((i - 1) * 0.13, 0, -0.42);
      feather.rotation.y = (i - 1) * 0.16;
      feather.castShadow = true;
      this.tailGroup.add(feather);
    }
    this.tailGroup.rotation.x = 0.5;
    this.bird.add(this.tailGroup);

    // Wings: layered feather slabs, flap when flying/mobbing.
    for (const side of [-1, 1] as const) {
      const wing = side < 0 ? this.leftWing : this.rightWing;
      const inner = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.42), wingMat);
      inner.position.set(side * 0.36, 0, -0.02);
      inner.castShadow = true;
      const outer = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 0.32), tailMat);
      outer.position.set(side * 0.88, -0.02, -0.1);
      outer.rotation.y = side * 0.22;
      outer.castShadow = true;
      wing.add(inner, outer);
      wing.position.set(side * 0.24, 0.22, 0.05);
      this.bird.add(wing);
    }

    // Little zygodactyl feet for perching.
    for (const side of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.22, 6), footMat);
      foot.position.set(side * 0.14, -0.44, 0.08);
      this.bird.add(foot);
    }

    this.bird.scale.setScalar(1.25);
    this.root.add(this.bird);
  }

  /** Speech bubble while squawking at a gun-exposed player. */
  public setSquawk(text: string): void {
    if (text === this.squawkText) return;
    this.squawkText = text;
    if (!text) {
      if (this.squawkSprite) this.squawkSprite.visible = false;
      return;
    }
    const font = '800 34px "Nunito", "Trebuchet MS", sans-serif';
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.font = font;
    const textW = Math.ceil(ctx.measureText(text).width);
    const padX = 36;
    const margin = 12;
    const boxW = Math.max(260, textW + padX * 2);
    const boxH = 74;
    const tailH = 14;

    canvas.width = boxW + margin * 2;
    canvas.height = boxH + margin * 2 + tailH;

    // Re-apply font after resizing canvas (canvas resize resets context state)
    ctx.font = font;
    ctx.fillStyle = 'rgba(250, 245, 234, 0.96)';
    ctx.strokeStyle = '#c22e2e';
    ctx.lineWidth = 5;
    roundRect(ctx, margin, margin, boxW, boxH, 24);
    ctx.fill();
    ctx.stroke();

    // Small speech pointer tail at bottom center
    const cx = canvas.width / 2;
    const botY = margin + boxH;
    ctx.beginPath();
    ctx.moveTo(cx - 12, botY - 2);
    ctx.lineTo(cx, botY + tailH);
    ctx.lineTo(cx + 12, botY - 2);
    ctx.closePath();
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8f1414';
    ctx.fillText(text, cx, margin + boxH / 2 + 1, boxW - padX);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;

    const worldH = 0.78;
    const worldW = worldH * (canvas.width / canvas.height);

    if (!this.squawkSprite) {
      this.squawkSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })
      );
      this.squawkSprite.position.set(0, 1.38, 0);
      this.squawkSprite.renderOrder = 14;
      this.root.add(this.squawkSprite);
    } else {
      const mat = this.squawkSprite.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.map = tex;
      mat.needsUpdate = true;
    }
    this.squawkSprite.scale.set(worldW, worldH, 1);
    this.squawkSprite.visible = true;
  }

  public update(dt: number, time: number): void {
    const lerp = Math.min(1, dt * 10);
    this.root.position.x += (this.targetX - this.root.position.x) * lerp;
    this.root.position.y += (this.targetY - this.root.position.y) * lerp;
    this.root.position.z += (this.targetZ - this.root.position.z) * lerp;

    let diff = this.targetRotY - this.bird.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.bird.rotation.y += diff * Math.min(1, dt * 8);

    const flying = this.state !== 'perched';
    // Perched parrots sit upright; flying ones level out.
    const targetPitch = flying ? 0.55 : 0.05;
    this.bird.rotation.x += (targetPitch - this.bird.rotation.x) * Math.min(1, dt * 5);

    if (flying) {
      const flapSpeed = this.state === 'mobbing' ? 17 : 13;
      const flap = Math.sin(time * flapSpeed + this.phase) * 0.85;
      this.leftWing.rotation.z = -flap;
      this.rightWing.rotation.z = flap;
      this.tailGroup.rotation.x = 0.15 + Math.sin(time * flapSpeed + this.phase) * 0.08;
    } else {
      // Folded wings, head-bob preen, tail flicks.
      this.leftWing.rotation.z += (0.85 - this.leftWing.rotation.z) * Math.min(1, dt * 6);
      this.rightWing.rotation.z += (-0.85 - this.rightWing.rotation.z) * Math.min(1, dt * 6);
      this.headGroup.rotation.y = Math.sin(time * 0.9 + this.phase) * 0.55;
      this.headGroup.rotation.x = Math.max(0, Math.sin(time * 1.7 + this.phase)) * 0.35;
      this.tailGroup.rotation.x = 0.5 + Math.sin(time * 2.3 + this.phase) * 0.1;
    }
    if (this.squawking) {
      // Agitated head thrusts while snitching.
      this.headGroup.rotation.x = Math.sin(time * 22 + this.phase) * 0.3;
    }
  }

  public dispose(): void {
    if (this.squawkSprite) {
      (this.squawkSprite.material as THREE.SpriteMaterial).map?.dispose();
      this.squawkSprite.material.dispose();
    }
  }
}
