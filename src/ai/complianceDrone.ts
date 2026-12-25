import * as THREE from 'three';
import { getAVLedTexture } from '../world/textures';

export interface DroneUpdateResult {
  lockPercent: number;
  outrunProgress: number; // 0..1 (8 seconds of fast driving clears heat -> +1,000 UNGOVERNABLE!)
  speedGovernorActive: boolean;
  clearedHeat: boolean;
  shakenOff: boolean;
}

const OUTRUN_SECONDS_REQUIRED = 8.0;

/**
 * Glowing white SFMTA Compliance Drone:
 * Swoops overhead projecting a bright spotlight + floating sprite banner:
 * "PLEASE PULL OVER FOR SOFTWARE UPDATE"
 * Outrunning it for 8 seconds clears the heat and awards +1,000 UNGOVERNABLE!
 */
export class ComplianceDrone {
  public readonly root = new THREE.Group();
  public active = false;
  public lockPercent = 0;
  public outrunSeconds = 0;

  private readonly rotors: THREE.Mesh[] = [];
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly strobeL: THREE.MeshBasicMaterial;
  private readonly strobeR: THREE.MeshBasicMaterial;
  private hoverTime = 0;

  constructor(scene: THREE.Scene) {
    // Glowing pearlescent white SFMTA body
    const whiteMat = new THREE.MeshStandardMaterial({
      color: '#f4f8fc',
      emissive: '#cceeff',
      emissiveIntensity: 0.35,
      metalness: 0.35,
      roughness: 0.22,
    });
    const hull = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 1), whiteMat);
    hull.scale.set(1.25, 0.55, 1.25);
    this.root.add(hull);

    // SFMTA cyan accent halo ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.38, 0.09, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x2cf6ff })
    );
    ring.rotation.x = Math.PI / 2;
    this.root.add(ring);

    // 4 spinning quad-rotor blades
    const rotorGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.05, 12);
    const rotorMat = new THREE.MeshBasicMaterial({
      color: 0xd8f3ff,
      transparent: true,
      opacity: 0.55,
    });
    const armCoords: [number, number][] = [
      [-1.35, -1.35],
      [1.35, -1.35],
      [-1.35, 1.35],
      [1.35, 1.35],
    ];
    for (const [ax, az] of armCoords) {
      const r = new THREE.Mesh(rotorGeo, rotorMat);
      r.position.set(ax, 0.28, az);
      this.root.add(r);
      this.rotors.push(r);
    }

    // Polite amber/cyan strobes
    this.strobeL = new THREE.MeshBasicMaterial({ color: 0xffbe3d });
    this.strobeR = new THREE.MeshBasicMaterial({ color: 0x2cf6ff });
    const lightL = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), this.strobeL);
    lightL.position.set(-0.75, -0.1, 0.85);
    const lightR = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), this.strobeR);
    lightR.position.set(0.75, -0.1, 0.85);
    this.root.add(lightL, lightR);

    // Downward spotlight cone
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0x8beeff,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(4.4, 12.5, 18, 1, true), this.beamMat);
    beam.position.y = -6.2;
    this.root.add(beam);

    // Crisp camera-facing floating Sprite banner: "PLEASE PULL OVER FOR SOFTWARE UPDATE"
    const signSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getAVLedTexture('PLEASE PULL OVER FOR SOFTWARE UPDATE', 'warn'),
        transparent: true,
        depthWrite: false,
      })
    );
    signSprite.scale.set(7.6, 1.42, 1);
    signSprite.position.y = 1.85;
    this.root.add(signSprite);

    this.root.visible = false;
    scene.add(this.root);
  }

  public setActive(active: boolean, playerPos?: THREE.Vector3): void {
    if (active && !this.active && playerPos) {
      this.root.position.set(playerPos.x, playerPos.y + 24, playerPos.z - 14);
      this.lockPercent = 15;
      this.outrunSeconds = 0;
    }
    if (!active) {
      this.lockPercent = 0;
      this.outrunSeconds = 0;
    }
    this.active = active;
    this.root.visible = active;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeed: number,
    isDrifting: boolean,
    isAirborne: boolean,
    honkJustPressed: boolean
  ): DroneUpdateResult {
    if (!this.active) {
      return {
        lockPercent: 0,
        outrunProgress: 0,
        speedGovernorActive: false,
        clearedHeat: false,
        shakenOff: false,
      };
    }

    this.hoverTime += dt;
    const targetX = playerPos.x + Math.sin(this.hoverTime * 1.8) * 3.4;
    const targetY = playerPos.y + 10.2 + Math.sin(this.hoverTime * 3.8) * 0.7;
    const targetZ = playerPos.z + Math.cos(this.hoverTime * 1.4) * 3.4;

    this.root.position.x = THREE.MathUtils.lerp(this.root.position.x, targetX, Math.min(1, dt * 3.6));
    this.root.position.y = THREE.MathUtils.lerp(this.root.position.y, targetY, Math.min(1, dt * 3.0));
    this.root.position.z = THREE.MathUtils.lerp(this.root.position.z, targetZ, Math.min(1, dt * 3.6));

    for (const r of this.rotors) {
      r.rotation.y += dt * 28;
    }

    // Outrun timer: sustain high speed (> 20 u/s) for 8 seconds to shake SFMTA Drone -> +1,000 UNGOVERNABLE!
    if (Math.abs(playerSpeed) >= 20) {
      this.outrunSeconds += dt;
    } else {
      this.outrunSeconds = Math.max(0, this.outrunSeconds - dt * 0.6);
    }

    let clearedHeat = false;
    if (this.outrunSeconds >= OUTRUN_SECONDS_REQUIRED) {
      clearedHeat = true;
      this.setActive(false);
      return {
        lockPercent: 0,
        outrunProgress: 1,
        speedGovernorActive: false,
        clearedHeat: true,
        shakenOff: false,
      };
    }

    // Remote Override Beam Lock-on: charges while driving straight; shaken off by drifting, jumping, or honking!
    const prevLock = this.lockPercent;
    if (isDrifting || isAirborne) {
      this.lockPercent = Math.max(0, this.lockPercent - dt * 42);
    } else {
      this.lockPercent = Math.min(100, this.lockPercent + dt * 16);
    }
    if (honkJustPressed) {
      this.lockPercent = Math.max(0, this.lockPercent - 34);
    }

    const shakenOff = prevLock >= 55 && this.lockPercent <= 12;
    const speedGovernorActive = this.lockPercent >= 82;

    const flash = Math.floor(this.hoverTime * (speedGovernorActive ? 14 : 7)) % 2 === 0;
    this.strobeL.color.setHex(flash ? 0xffbe3d : 0xffffff);
    this.strobeR.color.setHex(flash ? 0x2cf6ff : 0xffffff);
    this.beamMat.color.setHex(speedGovernorActive ? 0xff4f6d : flash ? 0x8beeff : 0xffe08a);
    this.beamMat.opacity = speedGovernorActive ? 0.36 : 0.2;

    return {
      lockPercent: this.lockPercent,
      outrunProgress: this.outrunSeconds / OUTRUN_SECONDS_REQUIRED,
      speedGovernorActive,
      clearedHeat,
      shakenOff,
    };
  }
}
