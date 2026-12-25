import * as THREE from 'three';
import type { CheckpointDef } from '../types';
import { ROAD_COORDS, getTerrainHeight } from './terrain';

const MAX_CHEVRONS = 42;

/**
 * Crazy Taxi–style giant 3D floating golden directional arrow above the car
 * + glowing golden road GPS breadcrumbs tracing the exact street route to the next drop-off!
 */
export class NavigationGPS {
  private readonly arrowGroup = new THREE.Group();
  private readonly arrowMat: THREE.MeshStandardMaterial;
  private readonly chevronInst: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  private currentYaw = 0;
  private animTime = 0;

  constructor(scene: THREE.Scene) {
    // Chunky stylized 3D Crazy Taxi floating arrow!
    this.arrowMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xff8a24,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.2,
    });

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.34, 1.55), this.arrowMat);
    shaft.position.z = -0.55;
    const head = new THREE.Mesh(new THREE.ConeGeometry(1.15, 1.55, 4), this.arrowMat);
    head.rotation.x = Math.PI / 2;
    head.rotation.y = Math.PI / 4;
    head.scale.set(1, 1, 0.42);
    head.position.z = 0.85;

    this.arrowGroup.add(shaft, head);
    this.arrowGroup.visible = false;
    scene.add(this.arrowGroup);

    // Glowing golden GPS chevron breadcrumbs hovering along the shortest street route
    const chevGeo = new THREE.ConeGeometry(1.5, 2.2, 3);
    chevGeo.rotateX(Math.PI / 2);
    chevGeo.scale(1.1, 0.14, 1.0);
    const chevMat = new THREE.MeshBasicMaterial({
      color: 0xffcf56,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.chevronInst = new THREE.InstancedMesh(chevGeo, chevMat, MAX_CHEVRONS);
    this.chevronInst.frustumCulled = false;
    for (let i = 0; i < MAX_CHEVRONS; i++) {
      this.chevronInst.setMatrixAt(i, this.zeroMat);
    }
    this.chevronInst.instanceMatrix.needsUpdate = true;
    scene.add(this.chevronInst);
  }

  public setVisible(visible: boolean): void {
    this.arrowGroup.visible = visible;
    this.chevronInst.visible = visible;
  }

  private snapToRoadCoord(val: number): number {
    let best: number = ROAD_COORDS[0];
    let bestD = Infinity;
    for (let i = 0; i < ROAD_COORDS.length; i++) {
      const d = Math.abs(val - ROAD_COORDS[i]);
      if (d < bestD) {
        bestD = d;
        best = ROAD_COORDS[i];
      }
    }
    return best;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    checkpoint: CheckpointDef | null,
    isPlaying: boolean
  ): void {
    if (!isPlaying || !checkpoint) {
      this.setVisible(false);
      return;
    }
    this.setVisible(true);
    this.animTime += dt;

    // Build simple, intuitive L-shaped / street-snapped Manhattan route on SF grid:
    // Determine whether player is currently closer to an X-road or Z-road
    const nearX = this.snapToRoadCoord(playerPos.x);
    const nearZ = this.snapToRoadCoord(playerPos.z);
    const distToXRoad = Math.abs(playerPos.x - nearX);
    const distToZRoad = Math.abs(playerPos.z - nearZ);

    const waypoints: [number, number][] = [];
    if (Math.hypot(checkpoint.x - playerPos.x, checkpoint.z - playerPos.z) < 38) {
      // Final stretch — point straight at drop-off!
      waypoints.push([playerPos.x, playerPos.z], [checkpoint.x, checkpoint.z]);
    } else if (distToXRoad <= distToZRoad) {
      // Currently on a North-South avenue (x ≈ nearX): go along Z to checkpoint.z, then turn along X
      waypoints.push(
        [nearX, playerPos.z],
        [nearX, checkpoint.z],
        [checkpoint.x, checkpoint.z]
      );
    } else {
      // Currently on an East-West street (z ≈ nearZ): go along X to checkpoint.x, then turn along Z
      waypoints.push(
        [playerPos.x, nearZ],
        [checkpoint.x, nearZ],
        [checkpoint.x, checkpoint.z]
      );
    }

    // Pick lookahead point ~24m along the street route for the 3D Crazy Taxi arrow!
    let targetX = checkpoint.x;
    let targetZ = checkpoint.z;
    let remainingLook = 26;
    for (let s = 0; s < waypoints.length - 1; s++) {
      const [x0, z0] = waypoints[s];
      const [x1, z1] = waypoints[s + 1];
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      if (segLen < 0.5) continue;
      if (segLen >= remainingLook) {
        const t = remainingLook / segLen;
        targetX = x0 + (x1 - x0) * t;
        targetZ = z0 + (z1 - z0) * t;
        break;
      }
      remainingLook -= segLen;
    }

    // Smoothly rotate & bob the floating 3D arrow above the player's hatchback
    const desiredYaw = Math.atan2(targetX - playerPos.x, targetZ - playerPos.z);
    let diff = desiredYaw - this.currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * Math.min(1, dt * 10);

    const distToGoal = Math.hypot(checkpoint.x - playerPos.x, checkpoint.z - playerPos.z);
    const bob = Math.sin(this.animTime * 5.2) * 0.24;
    this.arrowGroup.position.set(playerPos.x, playerPos.y + 4.35 + bob, playerPos.z);
    this.arrowGroup.rotation.set(0, this.currentYaw, 0);

    // Glow bright lime-gold when closing in on drop-off!
    if (distToGoal < 55) {
      this.arrowMat.color.setHex(0x7bff8d);
      this.arrowMat.emissive.setHex(0x22cc55);
    } else {
      this.arrowMat.color.setHex(0xffd166);
      this.arrowMat.emissive.setHex(0xff8a24);
    }

    // Place animated glowing GPS road chevrons every 14 units along the route
    let idx = 0;
    const spacing = 14;
    const scrollOffset = (this.animTime * 18) % spacing;

    for (let s = 0; s < waypoints.length - 1 && idx < MAX_CHEVRONS; s++) {
      const [x0, z0] = waypoints[s];
      const [x1, z1] = waypoints[s + 1];
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      if (segLen < 4) continue;
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      const startD = s === 0 ? 10 + scrollOffset : scrollOffset;
      for (let d = startD; d < segLen - 4 && idx < MAX_CHEVRONS; d += spacing) {
        const t = d / segLen;
        const cx = x0 + (x1 - x0) * t;
        const cz = z0 + (z1 - z0) * t;
        const cy = getTerrainHeight(cx, cz) + 0.55;
        const pulse = 0.85 + Math.sin(this.animTime * 7 - idx * 0.5) * 0.18;
        this.dummy.position.set(cx, cy, cz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.setScalar(pulse);
        this.dummy.updateMatrix();
        this.chevronInst.setMatrixAt(idx, this.dummy.matrix);
        idx++;
      }
    }

    for (let i = idx; i < MAX_CHEVRONS; i++) {
      this.chevronInst.setMatrixAt(i, this.zeroMat);
    }
    this.chevronInst.instanceMatrix.needsUpdate = true;
  }
}
