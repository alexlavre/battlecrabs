import * as THREE from 'three';
import { getTerrainHeight } from '../../shared/worldData';
import { createStylizedMaterial } from './toonMaterials';

const gullBodyMat = createStylizedMaterial(0xf0ece2, { roughness: 0.78 });
const gullWingMat = createStylizedMaterial(0xcbd1d6, { roughness: 0.8 });
const gullTipMat = createStylizedMaterial(0x23272e, { roughness: 0.75 });
const gullBeakMat = createStylizedMaterial(0xe3a024, { roughness: 0.5 });
const gullEyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });

const strikeShadowGeo = new THREE.CircleGeometry(1.75, 20);
strikeShadowGeo.rotateX(-Math.PI / 2);

/**
 * Dramatic swooping Predator Seagull that dives from the sky to attack crabs!
 */
export class PredatorSeagullVisual {
  public readonly root = new THREE.Group();
  public readonly shadowMesh: THREE.Mesh;
  private readonly birdGroup = new THREE.Group();
  private readonly leftWing = new THREE.Group();
  private readonly rightWing = new THREE.Group();

  public targetX = 0;
  public targetY = 20;
  public targetZ = 0;
  public targetRotY = 0;
  public targetPitch = 0;
  public targetId = '';
  public strikeTargetX = 0;
  public strikeTargetZ = 0;
  public phase: 'dive' | 'escape' = 'dive';

  constructor() {
    // Sleek sculpted predator gull body
    const torso = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.75, 8), gullBodyMat);
    torso.rotation.x = Math.PI / 2;
    torso.castShadow = true;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), gullBodyMat);
    head.position.set(0, 0.08, 0.85);

    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.48, 6), gullBeakMat);
    beak.rotation.x = Math.PI / 2 + 0.12;
    beak.position.set(0, 0.04, 1.2);

    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), gullEyeMat);
      eye.position.set(s * 0.16, 0.14, 0.96);
      this.birdGroup.add(eye);
    }

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.6), gullTipMat);
    tail.position.set(0, 0.04, -0.95);

    // Wide sweeping wings with dark charcoal tips
    const innerL = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.07, 0.56), gullWingMat);
    innerL.position.set(-0.62, 0, 0.05);
    innerL.castShadow = true;
    const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.06, 0.38), gullTipMat);
    tipL.position.set(-1.55, -0.04, -0.08);
    tipL.rotation.y = 0.25;
    this.leftWing.add(innerL, tipL);

    const innerR = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.07, 0.56), gullWingMat);
    innerR.position.set(0.62, 0, 0.05);
    innerR.castShadow = true;
    const tipR = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.06, 0.38), gullTipMat);
    tipR.position.set(1.55, -0.04, -0.08);
    tipR.rotation.y = -0.25;
    this.rightWing.add(innerR, tipR);

    this.birdGroup.add(torso, head, beak, tail, this.leftWing, this.rightWing);
    this.birdGroup.scale.setScalar(1.38);
    this.root.add(this.birdGroup);

    // Growing warning shadow directly on the sand beneath the diving gull!
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x160f0b,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(strikeShadowGeo, shadowMat);
  }

  public update(dt: number, time: number): void {
    const lerp = Math.min(1, dt * 14);
    this.root.position.x += (this.targetX - this.root.position.x) * lerp;
    this.root.position.y += (this.targetY - this.root.position.y) * lerp;
    this.root.position.z += (this.targetZ - this.root.position.z) * lerp;

    let diff = this.targetRotY - this.birdGroup.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.birdGroup.rotation.y += diff * Math.min(1, dt * 14);
    this.birdGroup.rotation.x += (this.targetPitch - this.birdGroup.rotation.x) * lerp;

    if (this.phase === 'dive') {
      // Sleek folded-back predatory dive posture!
      this.leftWing.rotation.z = 0.25 + Math.sin(time * 9) * 0.08;
      this.leftWing.rotation.y = -0.45;
      this.rightWing.rotation.z = -0.25 - Math.sin(time * 9) * 0.08;
      this.rightWing.rotation.y = 0.45;
    } else {
      // Heavy wingbeats climbing back up into the golden sky
      const flap = Math.sin(time * 14) * 0.65;
      this.leftWing.rotation.z = -flap;
      this.leftWing.rotation.y = 0;
      this.rightWing.rotation.z = flap;
      this.rightWing.rotation.y = 0;
    }

    // Update shadow directly on sand beneath bird
    const gx = this.root.position.x;
    const gz = this.root.position.z;
    const gy = getTerrainHeight(gx, gz);
    const height = Math.max(0.5, this.root.position.y - gy);
    this.shadowMesh.position.set(gx, gy + 0.06, gz);
    const closeness = Math.max(0.25, Math.min(1.35, 1.35 - height / 28));
    this.shadowMesh.scale.setScalar(closeness);
    (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity =
      this.phase === 'dive' ? 0.14 + closeness * 0.34 : Math.max(0, 0.22 - height / 45);
  }

  public dispose(): void {
    (this.shadowMesh.material as THREE.Material).dispose();
  }
}
