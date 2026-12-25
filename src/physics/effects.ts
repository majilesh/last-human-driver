import * as THREE from 'three';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 220;
const MAX_SKIDS = 240;

export class EffectsPool {
  private particles: Particle[] = [];
  private particleMesh: THREE.InstancedMesh;
  private skidMesh: THREE.InstancedMesh;
  private skidIndex = 0;
  private honkRing: THREE.Mesh;
  private honkRingAge = 99;

  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(scene: THREE.Scene) {
    // Pooled low-poly puffs / sparks / steam
    const pGeo = new THREE.IcosahedronGeometry(0.45, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        startScale: 0.4,
        endScale: 1.2,
        color: new THREE.Color(0xffffff),
      });
      this.particleMesh.setMatrixAt(i, this.zeroMatrix);
      this.particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.particleMesh);

    // Pooled skidmark quads
    const sGeo = new THREE.PlaneGeometry(0.55, 1.8);
    sGeo.rotateX(-Math.PI / 2);
    const sMat = new THREE.MeshBasicMaterial({
      color: 0x14171d,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    this.skidMesh = new THREE.InstancedMesh(sGeo, sMat, MAX_SKIDS);
    this.skidMesh.frustumCulled = false;
    for (let i = 0; i < MAX_SKIDS; i++) {
      this.skidMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.skidMesh);

    // Vivid expanding Golden Honk Soundwave Ring (reads unmistakably even on muted video!)
    const ringGeo = new THREE.RingGeometry(0.76, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd15c,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.honkRing = new THREE.Mesh(ringGeo, ringMat);
    this.honkRing.visible = false;
    scene.add(this.honkRing);
  }

  public spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    maxAge: number,
    startScale: number,
    endScale: number
  ): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.pos.set(x, y, z);
        p.vel.set(vx, vy, vz);
        p.age = 0;
        p.maxAge = maxAge;
        p.startScale = startScale;
        p.endScale = endScale;
        p.color.setHex(colorHex);
        this.particleMesh.setColorAt(i, p.color);
        if (this.particleMesh.instanceColor) {
          this.particleMesh.instanceColor.needsUpdate = true;
        }
        return;
      }
    }
  }

  public addSkidmark(x: number, y: number, z: number, heading: number): void {
    this.dummy.position.set(x, y + 0.14, z);
    this.dummy.rotation.set(0, heading, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidIndex, this.dummy.matrix);
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.skidIndex = (this.skidIndex + 1) % MAX_SKIDS;
  }

  public triggerHonkWave(x: number, y: number, z: number): void {
    this.honkRing.position.set(x, y + 0.85, z);
    this.honkRing.scale.set(2, 1, 2);
    this.honkRing.visible = true;
    this.honkRingAge = 0;
  }

  /**
   * Bright orange/yellow exhaust backfire flame puff on Lambo V10 overrun crackle pops!
   */
  public spawnExhaustFlame(x: number, y: number, z: number, fwdX: number, fwdZ: number): void {
    this.spawnParticle(
      x,
      y,
      z,
      -fwdX * 5.5 + (Math.random() - 0.5) * 1.4,
      0.8 + Math.random() * 0.9,
      -fwdZ * 5.5 + (Math.random() - 0.5) * 1.4,
      Math.random() > 0.4 ? 0xff6b1a : 0xffd24c,
      0.19,
      0.42,
      0.95
    );
  }

  public reset(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
      this.particleMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < MAX_SKIDS; i++) {
      this.skidMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.skidIndex = 0;
    this.honkRing.visible = false;
    this.honkRingAge = 99;
  }

  public update(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.particleMesh.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      const t = p.age / p.maxAge;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - Math.min(1, dt * 1.8));
      const sc = p.startScale + (p.endScale - p.startScale) * t;
      const fade = 1 - t * t;
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(t * 2, t * 3, 0);
      this.dummy.scale.setScalar(Math.max(0.01, sc * fade));
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.honkRingAge < 0.72) {
      this.honkRingAge += dt;
      const t = Math.min(1, this.honkRingAge / 0.72);
      const radius = 3.5 + t * 42;
      this.honkRing.scale.set(radius, 1, radius);
      const mat = this.honkRing.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t * t) * 0.92;
      if (t >= 1) {
        this.honkRing.visible = false;
      }
    }
  }
}
