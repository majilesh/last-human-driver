import * as THREE from 'three';
import { CHECKPOINTS, getTerrainHeight } from './terrain';
import type { CheckpointDef } from '../types';

export class CheckpointManager {
  public readonly group = new THREE.Group();
  private currentIndex = 0;
  private beaconMesh: THREE.Mesh;
  private ringOuter: THREE.Mesh;
  private ringInner: THREE.Mesh;
  private floatArrow: THREE.Mesh;
  private glowLight: THREE.PointLight;
  private pulseTime = 0;

  constructor(scene: THREE.Scene) {
    // Tall translucent vertical beacon pillar
    const pillarGeo = new THREE.CylinderGeometry(5.5, 8.5, 72, 24, 1, true);
    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xffbe4f,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beaconMesh = new THREE.Mesh(pillarGeo, pillarMat);
    this.beaconMesh.position.y = 36;
    this.group.add(this.beaconMesh);

    // Ground target rings
    const outerGeo = new THREE.RingGeometry(9.2, 11.2, 36);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xffbe4f,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringOuter = new THREE.Mesh(outerGeo, outerMat);
    this.ringOuter.position.y = 0.35;
    this.group.add(this.ringOuter);

    const innerGeo = new THREE.RingGeometry(4.5, 6.2, 32);
    innerGeo.rotateX(-Math.PI / 2);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringInner = new THREE.Mesh(innerGeo, innerMat);
    this.ringInner.position.y = 0.4;
    this.group.add(this.ringInner);

    // Floating downward chevron cone
    const coneGeo = new THREE.ConeGeometry(3.2, 7.5, 6);
    coneGeo.rotateX(Math.PI);
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xff8a2b,
      emissiveIntensity: 0.8,
      roughness: 0.25,
      metalness: 0.2,
    });
    this.floatArrow = new THREE.Mesh(coneGeo, coneMat);
    this.floatArrow.position.y = 16;
    this.group.add(this.floatArrow);

    this.glowLight = new THREE.PointLight(0xffbe4f, 40, 45, 1.5);
    this.glowLight.position.y = 8;
    this.group.add(this.glowLight);

    scene.add(this.group);
    this.reset();
  }

  public reset(): void {
    this.currentIndex = 0;
    this.group.visible = true;
    this.applyCurrentTransform();
  }

  public getCurrent(): CheckpointDef | null {
    if (this.currentIndex >= CHECKPOINTS.length) return null;
    return CHECKPOINTS[this.currentIndex];
  }

  public getIndex(): number {
    return this.currentIndex;
  }

  public getTotal(): number {
    return CHECKPOINTS.length;
  }

  private applyCurrentTransform(): void {
    const cp = this.getCurrent();
    if (!cp) {
      this.group.visible = false;
      return;
    }
    const y = getTerrainHeight(cp.x, cp.z);
    this.group.position.set(cp.x, y, cp.z);

    (this.beaconMesh.material as THREE.MeshBasicMaterial).color.setHex(cp.color);
    (this.ringOuter.material as THREE.MeshBasicMaterial).color.setHex(cp.color);
    this.glowLight.color.setHex(cp.color);
  }

  public update(dt: number, playerPos: THREE.Vector3): CheckpointDef | null {
    const cp = this.getCurrent();
    if (!cp) return null;

    this.pulseTime += dt;
    const s = 1 + Math.sin(this.pulseTime * 4.2) * 0.08;
    this.ringOuter.scale.set(s, 1, s);
    this.ringInner.scale.set(1.12 - (s - 1), 1, 1.12 - (s - 1));
    this.floatArrow.position.y = 14 + Math.sin(this.pulseTime * 3.5) * 2.2;
    this.floatArrow.rotation.y += dt * 1.8;

    const dx = playerPos.x - cp.x;
    const dz = playerPos.z - cp.z;
    if (dx * dx + dz * dz <= cp.radius * cp.radius) {
      const completed = cp;
      this.currentIndex++;
      this.applyCurrentTransform();
      return completed;
    }
    return null;
  }
}
