import * as THREE from 'three';
import type { AnimalKind, AnimalState } from '../../shared/protocol';
import { addToonOutline, createStylizedMaterial, getShellTexture } from './toonMaterials';

// ---- Shared stylized wildlife materials ----
const turtleShellMat = createStylizedMaterial(
  0x3d6b3c,
  { map: getShellTexture(), roughness: 0.42, metalness: 0.06 },
  0.32
);
const turtleRimMat = createStylizedMaterial(0xc4954b, { roughness: 0.62 });
const turtleSkinMat = createStylizedMaterial(0x6e8c54, { roughness: 0.65 });
const turtleBellyMat = createStylizedMaterial(0xdec792, { roughness: 0.78 });

const snakeScaleA = createStylizedMaterial(0xb89652, { roughness: 0.48, metalness: 0.06 }, 0.25);
const snakeScaleB = createStylizedMaterial(0x524024, { roughness: 0.52 });
const snakeTongueMat = new THREE.MeshBasicMaterial({ color: 0xe62b2b });
const snakeEyeMat = new THREE.MeshBasicMaterial({ color: 0xffd23f });

const iguanaBodyMat = createStylizedMaterial(0x289974, { roughness: 0.46, metalness: 0.06 }, 0.3);
const iguanaDarkMat = createStylizedMaterial(0x185c4b, { roughness: 0.56 });
const iguanaSpineMat = createStylizedMaterial(0xd99b38, { roughness: 0.5 });
const iguanaDewlapMat = createStylizedMaterial(0xe06d38, { roughness: 0.62 });

const darkEyeMat = new THREE.MeshBasicMaterial({ color: 0x101010 });
const shadowMat = new THREE.MeshBasicMaterial({
  color: 0x1f1710,
  transparent: true,
  opacity: 0.26,
  depthWrite: false,
});

// Shared geometries
const shadowGeo = new THREE.CircleGeometry(0.62, 12);
shadowGeo.rotateX(-Math.PI / 2);

const turtleDomeGeo = new THREE.SphereGeometry(0.54, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
turtleDomeGeo.scale(1.06, 0.74, 1.26);
const turtleRimGeo = new THREE.TorusGeometry(0.52, 0.075, 7, 16);
turtleRimGeo.rotateX(Math.PI / 2);
turtleRimGeo.scale(1.06, 1, 1.26);
const turtleFlipperGeo = new THREE.SphereGeometry(0.22, 8, 6);
turtleFlipperGeo.scale(1.85, 0.26, 0.72);
const turtleHeadGeo = new THREE.SphereGeometry(0.18, 9, 7);
turtleHeadGeo.scale(0.92, 0.88, 1.24);

const snakeHeadGeo = new THREE.ConeGeometry(0.145, 0.34, 6);
snakeHeadGeo.rotateX(Math.PI / 2);
snakeHeadGeo.scale(1.15, 0.68, 1);

const iguanaTorsoGeo = new THREE.SphereGeometry(0.26, 10, 8);
iguanaTorsoGeo.scale(0.92, 0.78, 1.95);
const iguanaHeadGeo = new THREE.ConeGeometry(0.19, 0.42, 7);
iguanaHeadGeo.rotateX(Math.PI / 2);
iguanaHeadGeo.scale(0.92, 0.82, 1);
const iguanaLegGeo = new THREE.CylinderGeometry(0.045, 0.036, 0.34, 6);

export class WildlifeVisual {
  public readonly root: THREE.Group;
  public readonly kind: AnimalKind;

  public targetX = 0;
  public targetY = 0;
  public targetZ = 0;
  public targetRotY = 0;
  public state: AnimalState = 'idle';
  public hp = 40;
  public maxHp = 40;

  private readonly bodyGroup: THREE.Group;
  private readonly groundShadow: THREE.Mesh;

  // Turtle rig
  private turtleHead: THREE.Group | null = null;
  private turtleFlippers: THREE.Group[] = [];
  private turtleTail: THREE.Mesh | null = null;
  private hideAmount = 0;

  // Snake rig
  private snakeSegments: THREE.Group[] = [];
  private snakeTongue: THREE.Mesh | null = null;

  // Iguana rig
  private iguanaHead: THREE.Group | null = null;
  private iguanaTail: THREE.Group[] = [];
  private iguanaLegs: THREE.Group[] = [];

  // Floating HP bar
  private hpSprite: THREE.Sprite | null = null;
  private hpCanvas: HTMLCanvasElement | null = null;
  private hpTex: THREE.CanvasTexture | null = null;
  private renderedHp = -1;

  private animPhase = Math.random() * Math.PI * 2;
  private hitFlinch = 0;
  private initialized = false;

  constructor(kind: AnimalKind) {
    this.kind = kind;
    this.root = new THREE.Group();

    this.groundShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.groundShadow.position.y = 0.03;
    this.root.add(this.groundShadow);

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    if (kind === 'turtle') {
      this.buildTurtle();
      this.groundShadow.scale.set(1.18, 1, 1.32);
    } else if (kind === 'snake') {
      this.buildSnake();
      this.groundShadow.scale.set(0.75, 1, 1.45);
    } else {
      this.buildIguana();
      this.groundShadow.scale.set(0.88, 1, 1.42);
    }
  }

  private buildTurtle(): void {
    const shell = new THREE.Mesh(turtleDomeGeo, turtleShellMat);
    shell.position.y = 0.14;
    shell.castShadow = true;
    shell.receiveShadow = true;
    addToonOutline(shell, 1.05);
    this.bodyGroup.add(shell);

    const rim = new THREE.Mesh(turtleRimGeo, turtleRimMat);
    rim.position.y = 0.14;
    this.bodyGroup.add(rim);

    // Center dorsal ridge plates
    for (let i = -1; i <= 1; i++) {
      const scute = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.22), turtleRimMat);
      scute.position.set(0, 0.5 - Math.abs(i) * 0.05, i * 0.26);
      this.bodyGroup.add(scute);
    }

    const belly = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.44, 0.07, 10), turtleBellyMat);
    belly.scale.set(1.02, 1, 1.2);
    belly.position.y = 0.11;
    this.bodyGroup.add(belly);

    // Head group (retracts on 'hide')
    const headG = new THREE.Group();
    headG.position.set(0, 0.24, 0.72);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 7), turtleSkinMat);
    neck.rotation.x = Math.PI / 2;
    neck.position.z = -0.1;
    const head = new THREE.Mesh(turtleHeadGeo, turtleSkinMat);
    head.castShadow = true;
    head.position.set(0, 0.03, 0.06);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), darkEyeMat);
      eye.position.set(side * 0.11, 0.08, 0.16);
      headG.add(eye);
    }
    headG.add(neck, head);
    this.bodyGroup.add(headG);
    this.turtleHead = headG;

    // 4 paddling flippers (front larger, rear smaller)
    const flipperSpecs: Array<[number, number, number, number]> = [
      [-0.46, 0.15, 0.34, 1.0],
      [0.46, 0.15, 0.34, 1.0],
      [-0.4, 0.13, -0.4, 0.68],
      [0.4, 0.13, -0.4, 0.68],
    ];
    for (const [fx, fy, fz, s] of flipperSpecs) {
      const pivot = new THREE.Group();
      pivot.position.set(fx, fy, fz);
      const mesh = new THREE.Mesh(turtleFlipperGeo, turtleSkinMat);
      mesh.scale.setScalar(s);
      mesh.position.x = Math.sign(fx) * 0.22 * s;
      mesh.castShadow = true;
      pivot.add(mesh);
      this.bodyGroup.add(pivot);
      this.turtleFlippers.push(pivot);
    }

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.22, 5), turtleSkinMat);
    tail.rotation.x = -Math.PI / 2;
    tail.position.set(0, 0.16, -0.72);
    this.bodyGroup.add(tail);
    this.turtleTail = tail;
  }

  private buildSnake(): void {
    // 7 articulated tapering body segments (+ head at index 0)
    const radii = [0.11, 0.115, 0.11, 0.1, 0.088, 0.072, 0.052, 0.032];
    const spacing = 0.22;

    for (let i = 0; i < radii.length; i++) {
      const segGroup = new THREE.Group();
      segGroup.position.set(0, 0.095, 0.56 - i * spacing);
      if (i === 0) {
        const head = new THREE.Mesh(snakeHeadGeo, snakeScaleB);
        head.position.z = 0.08;
        head.castShadow = true;
        addToonOutline(head, 1.08);
        segGroup.add(head);

        for (const side of [-1, 1]) {
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), snakeEyeMat);
          eye.position.set(side * 0.085, 0.045, 0.1);
          segGroup.add(eye);
        }

        const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.012, 0.2), snakeTongueMat);
        tongue.position.set(0, 0, 0.28);
        segGroup.add(tongue);
        this.snakeTongue = tongue;
      } else {
        const mat = i % 2 === 1 ? snakeScaleA : snakeScaleB;
        const body = new THREE.Mesh(new THREE.SphereGeometry(radii[i], 8, 6), mat);
        body.scale.set(1.08, 0.72, 1.48);
        body.castShadow = true;
        segGroup.add(body);
      }
      this.bodyGroup.add(segGroup);
      this.snakeSegments.push(segGroup);
    }
  }

  private buildIguana(): void {
    const torso = new THREE.Mesh(iguanaTorsoGeo, iguanaBodyMat);
    torso.position.set(0, 0.26, 0);
    torso.castShadow = true;
    addToonOutline(torso, 1.06);
    this.bodyGroup.add(torso);

    // Dorsal spiny crest along the back
    for (let i = 0; i < 6; i++) {
      const spine = new THREE.Mesh(
        new THREE.ConeGeometry(0.036, 0.12 - i * 0.008, 4),
        iguanaSpineMat
      );
      spine.position.set(0, 0.46 - Math.abs(i - 2) * 0.015, 0.34 - i * 0.14);
      spine.rotation.x = -0.25;
      this.bodyGroup.add(spine);
    }

    // Head + orange dewlap throat
    const headG = new THREE.Group();
    headG.position.set(0, 0.36, 0.48);
    const headMesh = new THREE.Mesh(iguanaHeadGeo, iguanaBodyMat);
    headMesh.position.z = 0.14;
    headMesh.castShadow = true;
    headG.add(headMesh);

    const dewlap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 6), iguanaDewlapMat);
    dewlap.scale.set(0.45, 1.05, 1.15);
    dewlap.position.set(0, -0.1, 0.08);
    headG.add(dewlap);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), darkEyeMat);
      eye.position.set(side * 0.11, 0.06, 0.16);
      headG.add(eye);
    }
    this.bodyGroup.add(headG);
    this.iguanaHead = headG;

    // 4 splayed lizard legs
    const legPos: Array<[number, number]> = [
      [-0.22, 0.28],
      [0.22, 0.28],
      [-0.22, -0.26],
      [0.22, -0.26],
    ];
    for (const [lx, lz] of legPos) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, 0.2, lz);
      const leg = new THREE.Mesh(iguanaLegGeo, iguanaDarkMat);
      leg.rotation.z = Math.sign(lx) * 0.65;
      leg.position.set(Math.sign(lx) * 0.11, -0.09, 0);
      leg.castShadow = true;
      pivot.add(leg);
      this.bodyGroup.add(pivot);
      this.iguanaLegs.push(pivot);
    }

    // 4-segment swishing whip tail
    let parent: THREE.Object3D = this.bodyGroup;
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0.23 : 0, i === 0 ? -0.46 : -0.24);
      const r = 0.11 * (1 - i * 0.2);
      const mesh = new THREE.Mesh(
        new THREE.ConeGeometry(r, 0.32, 6),
        i % 2 === 0 ? iguanaBodyMat : iguanaDarkMat
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.z = -0.14;
      mesh.castShadow = true;
      seg.add(mesh);
      parent.add(seg);
      this.iguanaTail.push(seg);
      parent = seg;
    }
  }

  public snapTo(x: number, y: number, z: number, rotY: number): void {
    this.targetX = x;
    this.targetY = y;
    this.targetZ = z;
    this.targetRotY = rotY;
    this.root.position.set(x, y, z);
    this.root.rotation.y = rotY;
    this.initialized = true;
  }

  public triggerHitFlinch(): void {
    this.hitFlinch = 1.0;
  }

  public setHealth(hp: number, maxHp: number): void {
    this.hp = hp;
    this.maxHp = maxHp;

    const showBar = hp < maxHp && hp > 0;
    if (!showBar) {
      if (this.hpSprite) this.hpSprite.visible = false;
      this.renderedHp = hp;
      return;
    }

    if (!this.hpSprite) {
      this.hpCanvas = document.createElement('canvas');
      this.hpCanvas.width = 140;
      this.hpCanvas.height = 24;
      this.hpTex = new THREE.CanvasTexture(this.hpCanvas);
      this.hpTex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({
        map: this.hpTex,
        transparent: true,
        depthWrite: false,
        depthTest: true,
      });
      this.hpSprite = new THREE.Sprite(mat);
      this.hpSprite.scale.set(1.15, 0.2, 1);
      this.hpSprite.position.set(0, 1.05, 0);
      this.hpSprite.renderOrder = 11;
      this.root.add(this.hpSprite);
    }

    this.hpSprite.visible = true;
    if (this.renderedHp !== hp && this.hpCanvas && this.hpTex) {
      this.renderedHp = hp;
      const ctx = this.hpCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, 140, 24);
      const ratio = Math.max(0, Math.min(1, hp / maxHp));
      ctx.fillStyle = 'rgba(16, 12, 10, 0.85)';
      ctx.fillRect(3, 3, 134, 18);
      ctx.fillStyle = ratio > 0.5 ? '#5be38c' : '#f04a3a';
      ctx.fillRect(6, 6, Math.max(6, Math.round(128 * ratio)), 12);
      this.hpTex.needsUpdate = true;
    }
  }

  public update(dt: number, time: number): void {
    if (!this.initialized) {
      this.snapTo(this.targetX, this.targetY, this.targetZ, this.targetRotY);
    } else {
      const t = Math.min(1, dt * 11);
      this.root.position.x += (this.targetX - this.root.position.x) * t;
      this.root.position.y += (this.targetY - this.root.position.y) * t;
      this.root.position.z += (this.targetZ - this.root.position.z) * t;

      let diff = this.targetRotY - this.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.root.rotation.y += diff * Math.min(1, dt * 12);
    }

    const moving = this.state === 'walk' || this.state === 'flee';
    const speedMult = this.state === 'flee' ? 2.4 : moving ? 1.0 : 0.22;
    this.animPhase += dt * 7.5 * speedMult;

    this.bodyGroup.rotation.set(0, 0, 0);
    this.bodyGroup.position.set(0, 0, 0);

    if (this.hitFlinch > 0) {
      this.hitFlinch = Math.max(0, this.hitFlinch - dt * 4.5);
      this.bodyGroup.rotation.z = Math.sin(this.hitFlinch * Math.PI * 3) * 0.4 * this.hitFlinch;
      this.bodyGroup.position.y = this.hitFlinch * 0.14;
    }

    if (this.kind === 'turtle') {
      const targetHide = this.state === 'hide' ? 1 : 0;
      this.hideAmount += (targetHide - this.hideAmount) * Math.min(1, dt * 8);

      if (this.turtleHead) {
        this.turtleHead.position.z = 0.72 - this.hideAmount * 0.46;
        this.turtleHead.position.y = 0.24 - this.hideAmount * 0.06;
        this.turtleHead.scale.setScalar(1 - this.hideAmount * 0.45);
      }
      if (this.turtleTail) {
        this.turtleTail.position.z = -0.72 + this.hideAmount * 0.34;
      }
      const inWater = this.root.position.y <= -0.04;
      if (inWater) {
        this.bodyGroup.position.y += Math.sin(time * 2.6 + this.animPhase * 0.15) * 0.04;
      }
      this.bodyGroup.position.y -= this.hideAmount * 0.09;
      for (let i = 0; i < this.turtleFlippers.length; i++) {
        const fl = this.turtleFlippers[i];
        const side = i % 2 === 0 ? -1 : 1;
        const isFront = i < 2;
        const sweep =
          moving && this.hideAmount < 0.5
            ? Math.sin(this.animPhase + (isFront ? 0 : Math.PI) + (side > 0 ? 0.4 : 0)) *
              (isFront ? 0.52 : 0.36)
            : 0;
        fl.rotation.y = side * (-0.15 + this.hideAmount * 0.9) + sweep;
        fl.rotation.z = inWater && moving ? Math.cos(this.animPhase) * 0.28 * side : 0;
        fl.scale.setScalar(1 - this.hideAmount * 0.55);
      }
    } else if (this.kind === 'snake') {
      const amp = moving ? (this.state === 'flee' ? 0.22 : 0.16) : 0.05;
      for (let i = 0; i < this.snakeSegments.length; i++) {
        const seg = this.snakeSegments[i];
        const wave = Math.sin(this.animPhase * 1.35 - i * 0.72);
        seg.position.x = wave * amp * (0.45 + i * 0.12);
        seg.rotation.y = Math.cos(this.animPhase * 1.35 - i * 0.72) * amp * 1.6;
      }
      if (this.snakeTongue) {
        const flick = Math.sin(time * 6 + this.animPhase * 0.2) > 0.72;
        this.snakeTongue.visible = flick;
        if (flick) {
          this.snakeTongue.position.z = 0.26 + Math.sin(time * 36) * 0.04;
        }
      }
    } else {
      // Iguana
      if (this.iguanaHead) {
        const bob = !moving ? Math.max(0, Math.sin(time * 4.5 + this.animPhase * 0.1)) * 0.16 : 0;
        this.iguanaHead.rotation.x = -bob;
      }
      if (moving) {
        this.bodyGroup.rotation.y = Math.sin(this.animPhase * 1.6) * 0.14;
        this.bodyGroup.position.y += Math.abs(Math.sin(this.animPhase * 1.6)) * 0.04;
      }
      for (let i = 0; i < this.iguanaLegs.length; i++) {
        const leg = this.iguanaLegs[i];
        const diag = i === 0 || i === 3 ? 0 : Math.PI;
        leg.rotation.y = moving ? Math.sin(this.animPhase * 1.8 + diag) * 0.55 : 0;
      }
      for (let i = 0; i < this.iguanaTail.length; i++) {
        const seg = this.iguanaTail[i];
        seg.rotation.y =
          Math.sin(this.animPhase * 1.3 - i * 0.65) * (moving ? 0.26 : 0.07);
      }
    }
  }

  public dispose(): void {
    if (this.hpSprite) {
      this.hpTex?.dispose();
      this.hpSprite.material.dispose();
    }
  }
}
