import * as THREE from 'three';
import type { InputState } from '../types';
import {
  CITY_BLOCKS,
  JUMP_RAMPS,
  WORLD_BOUND,
  getTerrainHeight,
  getTerrainNormal,
  isOnRoad,
} from '../world/terrain';
import {
  createBumperStickerTexture,
  createLicensePlateTexture,
} from '../world/textures';
import type { EffectsPool } from './effects';

export interface PlayerFrameEvents {
  landedImpact: number; // > 0 if just landed from jump
  airtimeAward: number; // seconds of airtime if just landed > 0.35s
  crashIntensity: number; // > 0 if bumped a building or AV
  isDrifting: boolean;
  isBoosting: boolean;
  driftDeltaScore: number;
  rampLaunched: boolean;
}

export class PlayerCar {
  public readonly root = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly wheels: THREE.Group[] = [];
  private readonly frontWheelPivots: THREE.Group[] = [];
  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly sourdoughMat: THREE.MeshStandardMaterial;
  private readonly rackGroup: THREE.Group;
  private readonly hoodRig = new THREE.Group();
  private readonly pineTreePivot = new THREE.Group();
  private pineSwingAngle = 0;
  private pineSwingVel = 0;
  private wasOnRoad = true;

  public readonly position = new THREE.Vector3(0, 1, 64);
  public readonly velocity = new THREE.Vector3();
  public heading = Math.PI; // Facing North (-Z)
  public speed = 0; // Forward signed speed
  public lateralSpeed = 0;
  public grounded = true;
  public steerAngle = 0;
  public rpm = 0.15;
  public gear = 1;

  private airTimer = 0;
  private suspOffset = 0;
  private suspVel = 0;
  private pitchVisual = 0;
  private rollVisual = 0;
  private exhaustTimer = 0;
  private steamTimer = 0;
  private skidTimer = 0;
  private driftAccum = 0;
  private rampCooldown = 0;
  private crateWobble = 0;

  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpAlign = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    // 2004 Boxy Teal / Primer-Grey Hatchback Materials
    const tealMat = new THREE.MeshStandardMaterial({
      color: '#3f8f92',
      roughness: 0.52,
      metalness: 0.22,
    });
    const primerMat = new THREE.MeshStandardMaterial({
      color: '#939ba2', // Mismatched primer-grey door & fender!
      roughness: 0.85,
      metalness: 0.08,
    });
    const rustMat = new THREE.MeshStandardMaterial({
      color: '#8f4b2b',
      roughness: 0.95,
    });
    const plasticMat = new THREE.MeshStandardMaterial({
      color: '#252930',
      roughness: 0.85,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#243447',
      roughness: 0.15,
      metalness: 0.65,
      transparent: true,
      opacity: 0.82,
    });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: '#fff2c2',
      emissive: '#ffdf85',
      emissiveIntensity: 1.2,
    });
    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: '#991b1b',
      emissive: '#ff2b3a',
      emissiveIntensity: 0.35,
    });

    // Main lower chassis (boxy 2004 hatch: width 2.1, height 0.85, length 4.2)
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.85, 4.2), tealMat);
    lowerBody.position.y = 0.78;
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.bodyGroup.add(lowerBody);

    // Mismatched primer-grey driver door panel!
    const primerDoor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 1.38), primerMat);
    primerDoor.position.set(-1.04, 0.78, 0.15);
    this.bodyGroup.add(primerDoor);

    // Subtle rust patches near rear wheel arches
    const rustL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.65), rustMat);
    rustL.position.set(-1.05, 0.55, -1.25);
    const rustR = rustL.clone();
    rustR.position.x = 1.05;
    this.bodyGroup.add(rustL, rustR);

    // Hatchback greenhouse / cabin (shifted slightly rearward)
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.74, 2.35), tealMat);
    cabin.position.set(0, 1.54, -0.32);
    cabin.castShadow = true;
    this.bodyGroup.add(cabin);

    // Windows (front windshield, rear hatch glass, side windows)
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 0.62), glassMat);
    frontGlass.position.set(0, 1.55, 0.87);
    frontGlass.rotation.x = -0.22;
    this.bodyGroup.add(frontGlass);

    const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.68, 0.56), glassMat);
    rearGlass.position.set(0, 1.56, -1.51);
    rearGlass.rotation.y = Math.PI;
    rearGlass.rotation.x = -0.14;
    this.bodyGroup.add(rearGlass);

    const sideGlassL = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.52, 2.02), glassMat);
    sideGlassL.position.set(0, 1.56, -0.32);
    this.bodyGroup.add(sideGlassL);

    // Front & Rear black plastic bumpers
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.34, 0.34), plasticMat);
    frontBumper.position.set(0, 0.46, 2.08);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.36, 0.34), plasticMat);
    rearBumper.position.set(0, 0.46, -2.08);
    this.bodyGroup.add(frontBumper, rearBumper);

    // Headlights & Taillights
    for (const sx of [-0.72, 0.72]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.08), headlightMat);
      hl.position.set(sx, 0.86, 2.11);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.08), this.brakeLightMat);
      tl.position.set(sx, 0.92, -2.11);
      this.bodyGroup.add(hl, tl);
    }

    // Crooked rusty exhaust tailpipe
    const tailpipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.09, 0.55, 8),
      new THREE.MeshStandardMaterial({ color: '#6b6f75', metalness: 0.7, roughness: 0.4 })
    );
    tailpipe.rotation.x = Math.PI / 2;
    tailpipe.rotation.z = 0.14;
    tailpipe.position.set(0.68, 0.34, -2.28);
    this.bodyGroup.add(tailpipe);

    // ICONIC REAR BUMPER STICKER: "MY OTHER CAR IS A HORSE"
    const stickerMat = new THREE.MeshBasicMaterial({ map: createBumperStickerTexture() });
    const sticker = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.31), stickerMat);
    sticker.position.set(-0.32, 0.72, -2.12);
    sticker.rotation.y = Math.PI;
    sticker.rotation.z = -0.04; // Slightly crooked slap-on sticker!
    this.bodyGroup.add(sticker);

    // California License Plate: "HMN 04"
    const plateMat = new THREE.MeshBasicMaterial({ map: createLicensePlateTexture() });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.28), plateMat);
    plate.position.set(0.56, 0.66, -2.12);
    plate.rotation.y = Math.PI;
    this.bodyGroup.add(plate);

    // TILTED ROOF RACK + STRAPPED-DOWN CRATE OF GLOWING-WARM SOURDOUGH!
    this.rackGroup = new THREE.Group();
    const rackGroup = this.rackGroup;
    rackGroup.position.set(0, 1.94, -0.34);
    rackGroup.rotation.z = 0.045; // Slightly wonky 2004 roof rack

    const barMat = new THREE.MeshStandardMaterial({ color: '#2b303a', metalness: 0.5 });
    for (const bz of [-0.65, 0.65]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.07, 0.09), barMat);
      bar.position.set(0, 0.04, bz);
      rackGroup.add(bar);
    }

    // Wooden delivery crate
    const crateMat = new THREE.MeshStandardMaterial({ color: '#b57c45', roughness: 0.88 });
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.46, 1.24), crateMat);
    crate.position.y = 0.3;
    crate.castShadow = true;
    rackGroup.add(crate);

    // Glowing-warm artisan sourdough boules peeking out of the crate!
    this.sourdoughMat = new THREE.MeshStandardMaterial({
      color: '#e59a3e',
      emissive: '#ff8a24',
      emissiveIntensity: 0.85,
      roughness: 0.68,
    });
    const loafGeo = new THREE.SphereGeometry(0.32, 10, 8);
    const loafOffsets: [number, number][] = [
      [-0.32, -0.25],
      [0.32, -0.22],
      [-0.28, 0.28],
      [0.3, 0.26],
    ];
    for (const [lx, lz] of loafOffsets) {
      const loaf = new THREE.Mesh(loafGeo, this.sourdoughMat);
      loaf.scale.set(1.05, 0.65, 1.05);
      loaf.position.set(lx, 0.56, lz);
      rackGroup.add(loaf);
    }

    // Bungee straps holding the crate down
    const strapMat = new THREE.MeshStandardMaterial({ color: '#ff5233', roughness: 0.6 });
    const strap1 = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.05, 0.07), strapMat);
    strap1.position.set(0, 0.68, -0.22);
    const strap2 = strap1.clone();
    strap2.position.z = 0.22;
    rackGroup.add(strap1, strap2);

    this.bodyGroup.add(rackGroup);

    // HOOD CAM COCKPIT RIG: dented teal hood, windshield A-pillars, & wobbling pine-tree air freshener!
    const hoodMat = new THREE.MeshStandardMaterial({ color: '#3f8f92', roughness: 0.48, metalness: 0.22 });
    const dentMat = new THREE.MeshStandardMaterial({ color: '#8f98a0', roughness: 0.82 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.85 });

    // Dented hood plane visible from Hood Cam
    const hoodDeck = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.08, 1.32), hoodMat);
    hoodDeck.position.set(0, 1.24, 1.44);
    hoodDeck.rotation.x = 0.08;
    this.hoodRig.add(hoodDeck);

    // Subtle primer-grey hood dent!
    const hoodDent = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.34), dentMat);
    hoodDent.position.set(-0.38, 1.25, 1.56);
    hoodDent.rotation.set(0.08, 0.22, -0.05);
    this.hoodRig.add(hoodDent);

    // Windshield frame (left/right A-pillars + top header bar + dashboard lip)
    for (const sx of [-0.94, 0.94]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.95, 0.12), trimMat);
      pillar.position.set(sx, 1.78, 0.72);
      pillar.rotation.x = -0.24;
      this.hoodRig.add(pillar);
    }
    const topFrame = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.12, 0.14), trimMat);
    topFrame.position.set(0, 2.22, 0.56);
    this.hoodRig.add(topFrame);

    const dashLip = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.14, 0.34), trimMat);
    dashLip.position.set(0, 1.36, 0.78);
    this.hoodRig.add(dashLip);

    // Rearview mirror + swinging green pine-tree air freshener!
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.06), trimMat);
    mirror.position.set(0, 2.1, 0.64);
    this.hoodRig.add(mirror);

    this.pineTreePivot.position.set(0, 2.05, 0.66);
    const stringMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.16, 4),
      new THREE.MeshBasicMaterial({ color: 0xeaeaea })
    );
    stringMesh.position.y = -0.08;
    const pineMat = new THREE.MeshStandardMaterial({
      color: '#2fbf5f',
      emissive: '#104a22',
      emissiveIntensity: 0.35,
      roughness: 0.7,
    });
    const tier1 = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.13, 3), pineMat);
    tier1.position.y = -0.2;
    const tier2 = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.14, 3), pineMat);
    tier2.position.y = -0.28;
    const trunk = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.05, 0.02),
      new THREE.MeshStandardMaterial({ color: '#6b4c35' })
    );
    trunk.position.y = -0.36;
    this.pineTreePivot.add(stringMesh, tier1, tier2, trunk);
    this.hoodRig.add(this.pineTreePivot);

    this.hoodRig.visible = false;
    this.bodyGroup.add(this.hoodRig);
    this.root.add(this.bodyGroup);

    // 4 Wheels (steelies with hubcaps)
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.92 });
    const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.34, 10);
    rimGeo.rotateZ(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({ color: '#aeb6bf', metalness: 0.6, roughness: 0.4 });

    const wheelCoords: [number, number, boolean][] = [
      [-1.08, 1.32, true],
      [1.08, 1.32, true],
      [-1.08, -1.32, false],
      [1.08, -1.32, false],
    ];

    for (const [wx, wz, isFront] of wheelCoords) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, 0.42, wz);
      const wheelSpin = new THREE.Group();
      wheelSpin.add(new THREE.Mesh(wheelGeo, tireMat), new THREE.Mesh(rimGeo, rimMat));
      pivot.add(wheelSpin);
      this.root.add(pivot);
      this.wheels.push(wheelSpin);
      if (isFront) this.frontWheelPivots.push(pivot);
    }

    scene.add(this.root);
    this.reset();
  }

  public reset(): void {
    this.position.set(0, getTerrainHeight(0, 52), 52);
    this.velocity.set(0, 0, 0);
    this.heading = Math.PI; // Facing North (-Z) towards central AV intersection!
    this.speed = 0;
    this.lateralSpeed = 0;
    this.grounded = true;
    this.steerAngle = 0;
    this.airTimer = 0;
    this.suspOffset = 0;
    this.suspVel = 0;
    this.pitchVisual = 0;
    this.rollVisual = 0;
    this.driftAccum = 0;
    this.wasOnRoad = true;
    this.pineSwingAngle = 0;
    this.pineSwingVel = 0;
    this.syncVisuals(0.016, 100, false, false);
  }

  public setHoodView(active: boolean): void {
    this.hoodRig.visible = active;
  }

  public getForwardVector(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  public getTailpipePosition(target = new THREE.Vector3()): THREE.Vector3 {
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    return target.set(
      this.position.x - sinH * 2.38 + cosH * 0.68,
      this.position.y + 0.42,
      this.position.z - cosH * 2.38 - sinH * 0.68
    );
  }

  public getMph(): number {
    return Math.round(Math.abs(this.speed) * 1.95);
  }

  public update(
    dt: number,
    input: InputState,
    effects: EffectsPool,
    sourdoughTemp: number,
    allowControl: boolean,
    speedCapMultiplier = 1.0
  ): PlayerFrameEvents {
    const events: PlayerFrameEvents = {
      landedImpact: 0,
      airtimeAward: 0,
      crashIntensity: 0,
      isDrifting: false,
      isBoosting: false,
      driftDeltaScore: 0,
      rampLaunched: false,
    };

    if (this.rampCooldown > 0) this.rampCooldown -= dt;

    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    const throttle = allowControl ? (input.forward ? 1 : 0) - (input.backward ? 1 : 0) : 0;
    const steerInput = allowControl ? (input.left ? 1 : 0) - (input.right ? 1 : 0) : 0;
    const handbrake = allowControl && input.handbrake;
    const boosting = allowControl && input.boost && throttle > 0;
    events.isBoosting = boosting;

    // Decompose horizontal velocity into forward & lateral components
    let vFwd = this.velocity.x * fwdX + this.velocity.z * fwdZ;
    let vLat = this.velocity.x * rightX + this.velocity.z * rightZ;

    // Arcade acceleration & Redline Boost (respecting Drone speed governor if locked!)
    const maxSpeed = (boosting ? 58 : 43) * speedCapMultiplier;
    const accel = (boosting ? 45 : 31) * speedCapMultiplier;
    const reverseMax = -16;

    if (this.grounded) {
      if (throttle > 0) {
        vFwd += accel * throttle * dt;
      } else if (throttle < 0) {
        if (vFwd > 1.5) {
          vFwd -= 42 * dt; // Strong brakes
        } else {
          vFwd += 20 * throttle * dt;
        }
      } else {
        // Gentle engine braking
        vFwd *= Math.max(0, 1 - 1.35 * dt);
      }

      if (handbrake) {
        vFwd *= Math.max(0, 1 - 0.9 * dt);
      }

      vFwd = Math.max(reverseMax, Math.min(maxSpeed, vFwd));

      // Responsive speed-sensitive steering + drift kick
      const speedFactor = Math.min(1, Math.abs(vFwd) / 7.5);
      const dirSign = vFwd >= -0.5 ? 1 : -1;
      const turnRate = handbrake ? 2.85 : 2.25;
      const highSpeedDamp = 1 - Math.min(0.32, Math.abs(vFwd) / 145);
      this.heading += steerInput * turnRate * speedFactor * highSpeedDamp * dirSign * dt;

      // Lateral grip (drifting lowers lateral friction so the tail swings out joyfully!)
      const lateralGrip = handbrake ? 2.1 : 8.5;
      vLat *= Math.max(0, 1 - lateralGrip * dt);

      // Recompute forward/right after steering
      const nFwdX = Math.sin(this.heading);
      const nFwdZ = Math.cos(this.heading);
      const nRightX = Math.cos(this.heading);
      const nRightZ = -Math.sin(this.heading);

      this.velocity.x = nFwdX * vFwd + nRightX * vLat;
      this.velocity.z = nFwdZ * vFwd + nRightZ * vLat;

      // Hill gravity slope pull (feels authentically San Francisco!)
      getTerrainNormal(this.position.x, this.position.z, this.tmpNormal);
      this.velocity.x += this.tmpNormal.x * 16.5 * dt;
      this.velocity.z += this.tmpNormal.z * 16.5 * dt;

      // Subtle sidewalk curb bump & off-road drag!
      const nowOnRoad = isOnRoad(this.position.x, this.position.z, 0.25);
      if (nowOnRoad !== this.wasOnRoad) {
        this.suspVel -= 0.85; // Crisp suspension curb thump!
        this.wasOnRoad = nowOnRoad;
      }
      if (!nowOnRoad) {
        const drag = Math.max(0, 1 - 1.25 * dt);
        this.velocity.x *= drag;
        this.velocity.z *= drag;
      }
    }

    // Integrate horizontal motion
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // Collisions with city blocks & world edges
    const crash = this.resolveWorldCollisions();
    if (crash > 0) {
      events.crashIntensity = crash;
      this.crateWobble = Math.min(0.45, this.crateWobble + crash * 0.4);
      // Launch rogue golden sourdough loaf crumbs off roof rack on hard crashes!
      if (crash > 0.35) {
        for (let k = 0; k < 3; k++) {
          effects.spawnParticle(
            this.position.x + (Math.random() - 0.5) * 1.1,
            this.position.y + 2.6,
            this.position.z + (Math.random() - 0.5) * 1.1,
            (Math.random() - 0.5) * 10,
            6 + Math.random() * 5,
            (Math.random() - 0.5) * 10,
            0xe59a3e,
            1.1,
            0.65,
            0.55
          );
        }
      }
    }

    // Check iconic SF wooden construction jump ramps -> juicy Bullitt launch!
    if (this.grounded && this.rampCooldown <= 0 && Math.abs(vFwd) > 14) {
      for (let i = 0; i < JUMP_RAMPS.length; i++) {
        const r = JUMP_RAMPS[i];
        const dx = this.position.x - r.x;
        const dz = this.position.z - r.z;
        if (dx * dx + dz * dz < 26) {
          this.grounded = false;
          this.airTimer = 0;
          this.velocity.y = Math.max(this.velocity.y, r.launchVy + Math.min(4, Math.abs(vFwd) * 0.1));
          this.rampCooldown = 1.2;
          this.suspVel -= 1.6;
          events.rampLaunched = true;
          break;
        }
      }
    }

    // Vertical physics & hilltop airtime!
    const groundY = getTerrainHeight(this.position.x, this.position.z);
    if (this.grounded) {
      // Compute slope vertical velocity from hill cresting
      const nextGroundY = getTerrainHeight(
        this.position.x + this.velocity.x * 0.04,
        this.position.z + this.velocity.z * 0.04
      );
      const slopeVy = (nextGroundY - groundY) / 0.04;

      // If cresting a steep hill fast, launch airborne!
      if (this.velocity.y - slopeVy > 4.2 && Math.abs(vFwd) > 20) {
        this.grounded = false;
        this.airTimer = 0;
      } else {
        this.position.y = groundY;
        this.velocity.y = slopeVy;
      }
    }

    if (!this.grounded) {
      this.airTimer += dt;
      this.velocity.y -= 28.0 * dt; // Snappy arcade gravity
      this.position.y += this.velocity.y * dt;

      if (this.position.y <= groundY) {
        this.position.y = groundY;
        const impact = Math.abs(this.velocity.y);
        this.velocity.y = 0;
        this.grounded = true;
        if (impact > 4.5) {
          events.landedImpact = Math.min(1, impact / 18);
          this.suspVel -= impact * 0.14;
        }
        if (this.airTimer >= 0.38) {
          events.airtimeAward = this.airTimer;
        }
        this.airTimer = 0;
      }
    }

    // Update telemetry
    this.speed = this.velocity.x * Math.sin(this.heading) + this.velocity.z * Math.cos(this.heading);
    this.lateralSpeed =
      this.velocity.x * Math.cos(this.heading) - this.velocity.z * Math.sin(this.heading);
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, steerInput * 0.45, Math.min(1, dt * 12));

    // Gear & RPM calculation (supports 6-speed Ferrari/Lambo mode and 5-speed Civic '04!)
    const absSpd = Math.abs(this.speed);
    this.gear = Math.min(6, Math.max(1, Math.floor(absSpd / 9.0) + 1));
    const gearMin = (this.gear - 1) * 9.0;
    const gearNorm = (absSpd - gearMin) / 9.8;
    this.rpm = THREE.MathUtils.clamp(
      0.16 + gearNorm * 0.78 + (boosting ? 0.16 : 0),
      0.15,
      1.0
    );

    // Drift detection & skidmarks + sparks
    const drifting =
      this.grounded && Math.abs(this.lateralSpeed) > 4.5 && absSpd > 10;
    events.isDrifting = drifting;
    if (drifting) {
      this.driftAccum += dt * Math.abs(this.lateralSpeed) * 6;
      if (this.driftAccum >= 25) {
        events.driftDeltaScore = Math.floor(this.driftAccum);
        this.driftAccum = 0;
      }
      this.skidTimer += dt;
      if (this.skidTimer >= 0.032) {
        this.skidTimer = 0;
        const rx = Math.cos(this.heading) * 1.05;
        const rz = -Math.sin(this.heading) * 1.05;
        const bx = this.position.x - Math.sin(this.heading) * 1.3;
        const bz = this.position.z - Math.cos(this.heading) * 1.3;
        effects.addSkidmark(bx - rx, this.position.y, bz - rz, this.heading);
        effects.addSkidmark(bx + rx, this.position.y, bz + rz, this.heading);

        // Drift sparks & tire smoke
        effects.spawnParticle(
          bx + (Math.random() > 0.5 ? rx : -rx),
          this.position.y + 0.25,
          bz + (Math.random() > 0.5 ? rz : -rz),
          (Math.random() - 0.5) * 4,
          1.5 + Math.random() * 2.5,
          (Math.random() - 0.5) * 4,
          handbrake ? 0xffb347 : 0xd8dce3,
          0.38,
          0.35,
          0.9
        );
      }
    }

    // Sputtering 2004 exhaust puffs (louder/fiery on Redline Boost!)
    this.exhaustTimer += dt;
    const exhaustRate = boosting ? 0.035 : absSpd > 3 ? 0.08 : 0.17;
    if (this.exhaustTimer >= exhaustRate) {
      this.exhaustTimer = 0;
      const ex = this.position.x - Math.sin(this.heading) * 2.35 + Math.cos(this.heading) * 0.68;
      const ez = this.position.z - Math.cos(this.heading) * 2.35 - Math.sin(this.heading) * 0.68;
      effects.spawnParticle(
        ex,
        this.position.y + 0.38,
        ez,
        -Math.sin(this.heading) * 2 + (Math.random() - 0.5) * 1.2,
        1.1 + Math.random() * 0.8,
        -Math.cos(this.heading) * 2 + (Math.random() - 0.5) * 1.2,
        boosting && Math.random() > 0.45 ? 0xff7b29 : 0x9aa2ad,
        boosting ? 0.32 : 0.55,
        0.24,
        0.85
      );
    }

    // Warm sourdough steam rising from roof crate!
    this.steamTimer += dt;
    if (this.steamTimer >= 0.22 && sourdoughTemp > 20) {
      this.steamTimer = 0;
      effects.spawnParticle(
        this.position.x + (Math.random() - 0.5) * 0.7,
        this.position.y + 2.6,
        this.position.z + (Math.random() - 0.5) * 0.7,
        (Math.random() - 0.5) * 0.6,
        1.4 + Math.random() * 0.6,
        (Math.random() - 0.5) * 0.6,
        0xfff2d6,
        0.75,
        0.2,
        0.7
      );
    }

    // Brake lights glow
    this.brakeLightMat.emissiveIntensity =
      (throttle < 0 || handbrake) ? 2.2 : 0.35;

    // Suspension & visual body sync
    this.syncVisuals(dt, sourdoughTemp, boosting, throttle > 0);

    return events;
  }

  private resolveWorldCollisions(): number {
    let maxImpact = 0;
    const carRadius = 1.65;

    // Outer waterfront seawall bounds
    const limit = WORLD_BOUND - 6;
    if (this.position.x < -limit) {
      this.position.x = -limit;
      maxImpact = Math.max(maxImpact, Math.abs(this.velocity.x));
      this.velocity.x = Math.abs(this.velocity.x) * 0.4;
    } else if (this.position.x > limit) {
      this.position.x = limit;
      maxImpact = Math.max(maxImpact, Math.abs(this.velocity.x));
      this.velocity.x = -Math.abs(this.velocity.x) * 0.4;
    }
    if (this.position.z < -limit) {
      this.position.z = -limit;
      maxImpact = Math.max(maxImpact, Math.abs(this.velocity.z));
      this.velocity.z = Math.abs(this.velocity.z) * 0.4;
    } else if (this.position.z > limit) {
      this.position.z = limit;
      maxImpact = Math.max(maxImpact, Math.abs(this.velocity.z));
      this.velocity.z = -Math.abs(this.velocity.z) * 0.4;
    }

    // City block building footprints (skip open pedestrian plazas!)
    for (let i = 0; i < CITY_BLOCKS.length; i++) {
      const b = CITY_BLOCKS[i];
      if (b.isPlaza) continue;
      if (
        this.position.x > b.minX - carRadius &&
        this.position.x < b.maxX + carRadius &&
        this.position.z > b.minZ - carRadius &&
        this.position.z < b.maxZ + carRadius
      ) {
        const penL = Math.abs(this.position.x - (b.minX - carRadius));
        const penR = Math.abs(b.maxX + carRadius - this.position.x);
        const penT = Math.abs(this.position.z - (b.minZ - carRadius));
        const penB = Math.abs(b.maxZ + carRadius - this.position.z);
        const m = Math.min(penL, penR, penT, penB);

        if (m === penL) {
          this.position.x = b.minX - carRadius;
          maxImpact = Math.max(maxImpact, Math.abs(this.velocity.x));
          this.velocity.x = -Math.abs(this.velocity.x) * 0.2;
          this.velocity.z *= 0.94; // Smooth wall-slide so car never gets stuck!
        } else if (m === penR) {
          this.position.x = b.maxX + carRadius;
          maxImpact = Math.max(maxImpact, Math.abs(this.velocity.x));
          this.velocity.x = Math.abs(this.velocity.x) * 0.2;
          this.velocity.z *= 0.94;
        } else if (m === penT) {
          this.position.z = b.minZ - carRadius;
          maxImpact = Math.max(maxImpact, Math.abs(this.velocity.z));
          this.velocity.z = -Math.abs(this.velocity.z) * 0.2;
          this.velocity.x *= 0.94;
        } else {
          this.position.z = b.maxZ + carRadius;
          maxImpact = Math.max(maxImpact, Math.abs(this.velocity.z));
          this.velocity.z = Math.abs(this.velocity.z) * 0.2;
          this.velocity.x *= 0.94;
        }
      }
    }

    return maxImpact > 6 ? Math.min(1, maxImpact / 28) : 0;
  }

  public applyAVBump(awayX: number, awayZ: number, strength: number): void {
    this.velocity.x += awayX * strength;
    this.velocity.z += awayZ * strength;
    this.suspVel -= 1.2;
  }

  private syncVisuals(
    dt: number,
    sourdoughTemp: number,
    boosting: boolean,
    accelerating: boolean
  ): void {
    // Spring-damper suspension bounce
    const k = 95;
    const damp = 10;
    this.suspVel += (-k * this.suspOffset - damp * this.suspVel) * dt;
    this.suspOffset += this.suspVel * dt;
    this.suspOffset = THREE.MathUtils.clamp(this.suspOffset, -0.26, 0.24);

    // Subtle 2004 engine rattle + redline shake
    const rattle = boosting
      ? (Math.random() - 0.5) * 0.045
      : Math.sin(performance.now() * 0.045) * 0.012;

    const targetPitch = accelerating ? -0.055 : this.grounded ? 0.02 : -0.08;
    const targetRoll = THREE.MathUtils.clamp(-this.lateralSpeed * 0.016, -0.18, 0.18);
    this.pitchVisual = THREE.MathUtils.lerp(this.pitchVisual, targetPitch, Math.min(1, dt * 8));
    this.rollVisual = THREE.MathUtils.lerp(this.rollVisual, targetRoll, Math.min(1, dt * 9));

    this.bodyGroup.position.y = this.suspOffset + rattle;
    this.bodyGroup.rotation.x = this.pitchVisual;
    this.bodyGroup.rotation.z = this.rollVisual;

    // Physically wobble the roof sourdough crate on drifts & rough landings!
    this.crateWobble = THREE.MathUtils.lerp(this.crateWobble, 0, Math.min(1, dt * 4.5));
    const wobbleWave = Math.sin(performance.now() * 0.024) * this.crateWobble;
    this.rackGroup.rotation.z = 0.045 + THREE.MathUtils.clamp(-this.lateralSpeed * 0.022, -0.22, 0.22) + wobbleWave;
    this.rackGroup.rotation.x = THREE.MathUtils.clamp(this.suspOffset * 0.65, -0.18, 0.18);

    // Pendulum physics for Hood Cam pine-tree air freshener!
    const targetSwing = THREE.MathUtils.clamp(this.lateralSpeed * 0.055 + this.steerAngle * 0.45, -0.65, 0.65);
    this.pineSwingVel += ((targetSwing - this.pineSwingAngle) * 32 - this.pineSwingVel * 4.2) * dt;
    this.pineSwingAngle += this.pineSwingVel * dt;
    this.pineTreePivot.rotation.z = this.pineSwingAngle;
    this.pineTreePivot.rotation.x = THREE.MathUtils.clamp(-this.suspOffset * 1.4, -0.35, 0.35);

    // Sourdough warmth emissive glow reflects current Sourdough Temp!
    this.sourdoughMat.emissiveIntensity = 0.15 + (sourdoughTemp / 100) * 0.95;

    // Position & terrain-aligned orientation
    this.root.position.copy(this.position);
    getTerrainNormal(this.position.x, this.position.z, this.tmpNormal);
    if (!this.grounded) {
      this.tmpNormal.lerp(this.tmpUp, 0.7).normalize();
    }
    this.tmpAlign.setFromUnitVectors(this.tmpUp, this.tmpNormal);
    this.tmpQuat.setFromAxisAngle(this.tmpUp, this.heading);
    this.root.quaternion.copy(this.tmpAlign).multiply(this.tmpQuat);

    // Spin & steer wheels
    const wheelSpin = this.speed * dt * 2.4;
    for (const w of this.wheels) {
      w.rotation.x += wheelSpin;
    }
    for (const p of this.frontWheelPivots) {
      p.rotation.y = this.steerAngle;
    }
  }
}
