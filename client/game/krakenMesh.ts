import * as THREE from 'three';
import { createStylizedMaterial } from './toonMaterials';

/**
 * The Kraken (easter egg): a glossy purple-teal tentacle with suckers that
 * rises out of the sea, arches over its victim and slaps, while a domed
 * head with two huge eyes surfaces behind it to watch. Procedural, toon-
 * coherent, no assets. Animation is a small phase machine driven by the
 * server's kraken_warn / kraken_strike events:
 *   warn (0.4s): shadow grows, head rises, tentacle tip pokes up
 *   strike (~0.3s): tentacle arches and slaps down fast on the strike point
 *   retract (~1.1s): everything sinks back under the waves
 */

const SEGMENTS = 15;

const skinBase = new THREE.Color(0x3d2b63); // deep violet
const skinTip = new THREE.Color(0x1f7a72); // teal
const suckerMat = createStylizedMaterial(0xe8b7d4, { roughness: 0.35 });
const eyeWhiteMat = createStylizedMaterial(0xf4ecd8, { roughness: 0.25 });
const pupilMat = new THREE.MeshBasicMaterial({ color: 0x140f1e });
const shadowMat = new THREE.MeshBasicMaterial({
  color: 0x0a1420,
  transparent: true,
  opacity: 0,
  depthWrite: false,
});

interface Segment {
  mesh: THREE.Mesh;
  radius: number;
}

export class KrakenVisual {
  public readonly group = new THREE.Group();
  private segments: Segment[] = [];
  private smallSegments: Segment[] = [];
  private head: THREE.Group;
  private shadow: THREE.Mesh;
  private phase: 'warn' | 'strike' | 'retract' | 'done' = 'warn';
  private phaseTime = 0;
  private knockDirX = 0;
  private knockDirZ = 1;
  public slapped = false;

  constructor(x: number, z: number) {
    this.group.position.set(x, 0, z);

    // Growing dark shadow under the surface during the warning.
    const shadowGeo = new THREE.CircleGeometry(3.4, 26);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(shadowGeo, shadowMat.clone());
    this.shadow.position.y = 0.06;
    this.shadow.scale.setScalar(0.3);
    this.shadow.renderOrder = 3;
    this.group.add(this.shadow);

    // Main tentacle: tapered glossy segments, violet at the base shading
    // to teal at the tip, each with pale suckers on its inner face.
    for (let i = 0; i < SEGMENTS; i++) {
      const t = i / (SEGMENTS - 1);
      const radius = 0.88 * (1 - t * 0.78);
      const color = skinBase.clone().lerp(skinTip, t);
      const mat = createStylizedMaterial(color.getHex(), {
        roughness: 0.22, // wet gloss
        metalness: 0.08,
        emissive: 0x1a0f33,
        emissiveIntensity: 0.35,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), mat);
      mesh.scale.set(1, 1.25, 1);
      mesh.castShadow = true;
      // Suckers: two pale discs on the underside of each segment.
      for (const side of [-1, 1]) {
        const sucker = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 0.34, 8, 6),
          suckerMat
        );
        sucker.scale.set(1, 0.35, 1);
        sucker.position.set(side * radius * 0.42, -radius * 0.92, 0);
        mesh.add(sucker);
      }
      this.group.add(mesh);
      this.segments.push({ mesh, radius });
    }

    // A second, smaller tentacle curling up beside the main one.
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const radius = 0.42 * (1 - t * 0.75);
      const color = skinBase.clone().lerp(skinTip, t * 0.8);
      const mat = createStylizedMaterial(color.getHex(), {
        roughness: 0.22,
        emissive: 0x1a0f33,
        emissiveIntensity: 0.35,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), mat);
      mesh.scale.set(1, 1.3, 1);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.smallSegments.push({ mesh, radius });
    }

    // Domed head surfacing behind the tentacle, huge eyes watching.
    this.head = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.3, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      createStylizedMaterial(0x46306e, {
        roughness: 0.25,
        emissive: 0x1a0f33,
        emissiveIntensity: 0.4,
      })
    );
    dome.scale.set(1.15, 0.85, 1);
    dome.castShadow = true;
    this.head.add(dome);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 12), eyeWhiteMat);
      eye.position.set(side * 1.05, 0.55, 1.72);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), pupilMat);
      pupil.position.set(0, 0.05, 0.42);
      pupil.scale.set(0.55, 1.25, 0.6); // vertical slit pupil
      eye.add(pupil);
      // Heavy brow ridge, permanently unimpressed.
      const brow = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.28, 0.5),
        createStylizedMaterial(0x33224f, { roughness: 0.4 })
      );
      brow.position.set(side * 1.05, 1.12, 1.78);
      brow.rotation.z = side * -0.28;
      this.head.add(eye, brow);
    }
    this.head.position.set(0, -2.6, 0);
    this.group.add(this.head);

    this.pose(0, 0, 0);
  }

  public setKnockDirection(dirX: number, dirZ: number): void {
    this.knockDirX = dirX;
    this.knockDirZ = dirZ;
    // Head faces the victim (and the shore it kicks them toward).
    this.head.rotation.y = Math.atan2(dirX, dirZ);
    this.head.position.x = -dirX * 4.6;
    this.head.position.z = -dirZ * 4.6;
  }

  public beginStrike(): void {
    if (this.phase === 'warn') {
      this.phase = 'strike';
      this.phaseTime = 0;
    }
  }

  /**
   * rise: 0 submerged -> 1 fully arched. slap: 0 arched -> 1 tip slammed
   * down on the strike point. headRise: 0 hidden -> 1 surfaced.
   */
  private pose(rise: number, slap: number, headRise: number): void {
    // Tentacle base sits seaward of the victim; tip lands on the strike
    // point (group origin). The arch leans over the victim before slapping.
    const baseX = -this.knockDirX * 3.6;
    const baseZ = -this.knockDirZ * 3.6;
    for (let i = 0; i < this.segments.length; i++) {
      const t = i / (this.segments.length - 1);
      const seg = this.segments[i];
      // Horizontal: base -> strike point, with a sideways S-curve.
      const sway = Math.sin(t * Math.PI * 1.6) * 0.55 * rise;
      const perpX = -this.knockDirZ;
      const perpZ = this.knockDirX;
      const x = baseX * (1 - t) + perpX * sway;
      const z = baseZ * (1 - t) + perpZ * sway;
      // Vertical: submerged -> high arch -> tip slams to the surface.
      const arch = Math.sin(Math.min(1, t * 1.12) * Math.PI * 0.62) * 5.6;
      const tipDrop = slap * Math.pow(t, 2.4) * 4.9;
      const y = -1.6 + rise * (arch + 1.9) - tipDrop;
      seg.mesh.position.set(x, y, z);
      // Stretch along the curve direction for a continuous limb look.
      seg.mesh.rotation.z = Math.sin(t * Math.PI) * 0.5 * rise;
      seg.mesh.rotation.x = -slap * t * 0.7;
    }
    // Small tentacle: curls up on the other side, never slaps.
    const smallBaseX = this.knockDirZ * 3.1 - this.knockDirX * 1.6;
    const smallBaseZ = -this.knockDirX * 3.1 - this.knockDirZ * 1.6;
    for (let i = 0; i < this.smallSegments.length; i++) {
      const t = i / (this.smallSegments.length - 1);
      const seg = this.smallSegments[i];
      const curl = Math.sin(t * Math.PI * 1.3) * 1.1;
      seg.mesh.position.set(
        smallBaseX + this.knockDirZ * curl * 0.4,
        -1.2 + rise * (Math.sin(t * Math.PI * 0.55) * 3.1 + 1.2),
        smallBaseZ - this.knockDirX * curl * 0.4
      );
      seg.mesh.rotation.z = curl * 0.35;
    }
    this.head.position.y = -2.6 + headRise * 2.15;
    this.head.rotation.x = (1 - headRise) * 0.25;
  }

  /** Returns true when the animation is finished and can be disposed. */
  public update(dt: number, time: number): boolean {
    this.phaseTime += dt;
    const shadowMatRef = this.shadow.material as THREE.MeshBasicMaterial;
    if (this.phase === 'warn') {
      const t = Math.min(1, this.phaseTime / 0.4);
      shadowMatRef.opacity = 0.42 * t;
      this.shadow.scale.setScalar(0.3 + t * 1.05);
      // Tentacle tip pokes up, head begins to surface, everything trembles.
      const tremble = Math.sin(time * 26) * 0.03 * t;
      this.pose(t * 0.32, 0, t * 0.55);
      this.group.position.y = tremble;
      if (this.phaseTime > 2.4) this.beginStrike(); // safety if strike event lost
    } else if (this.phase === 'strike') {
      const t = this.phaseTime;
      const rise = Math.min(1, 0.32 + t * 4.2);
      const slapT = Math.max(0, Math.min(1, (t - 0.16) / 0.13));
      const slap = slapT * slapT;
      if (slapT >= 1 && !this.slapped) this.slapped = true;
      shadowMatRef.opacity = 0.42;
      this.pose(rise, slap, Math.min(1, 0.55 + t * 2.2));
      this.group.position.y = 0;
      if (t > 0.6) {
        this.phase = 'retract';
        this.phaseTime = 0;
      }
    } else if (this.phase === 'retract') {
      const t = Math.min(1, this.phaseTime / 1.15);
      const ease = t * t;
      shadowMatRef.opacity = 0.42 * (1 - t);
      this.pose(1 - ease, 1 - ease * 0.4, 1 - ease);
      if (t >= 1) this.phase = 'done';
    }
    return this.phase === 'done';
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mat = obj.material as THREE.Material;
        if (mat !== suckerMat && mat !== eyeWhiteMat && mat !== pupilMat) mat.dispose();
      }
    });
  }
}
