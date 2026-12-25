import * as THREE from 'three';
import type { AVSnapshot, ComboEvent } from '../types';
import { ROAD_COORDS, getTerrainHeight, getTerrainNormal } from '../world/terrain';
import { getAVLedTexture, getWokeAlertTexture, type LEDStyle } from '../world/textures';

const CRUISE_MESSAGES = [
  'AUTO-GLIDE 2.0X',
  'NAP MODE ACTIVE',
  'AV EXPRESS LANE',
  'ZERO HUMAN ERROR',
];

const PANIC_MESSAGES = [
  'LEGACY HUMAN DETECTED',
  'YIELDING FOR SAFETY',
  'PASSENGER WOKE UP :(',
  'PINGING DMV',
  'PLEASE USE WAYMO',
];

type Axis = 'x' | 'z';
type AVState = 'cruise' | 'warn' | 'panic';

interface AVUnit {
  id: number;
  isBus: boolean;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  lidarSpin: THREE.Object3D;
  lidarConeMat: THREE.MeshBasicMaterial;
  brakeMat: THREE.MeshStandardMaterial;
  ledMat: THREE.SpriteMaterial;
  ledSprite: THREE.Sprite;
  passengers: THREE.Group[]; // Jointed napping passengers who bolt upright on panic!
  alertMark: THREE.Sprite; // Floating "! ☕" sprite when passenger wakes up!
  axis: Axis;
  dir: 1 | -1;
  roadCoord: number; // Fixed coordinate of the road center
  laneOffset: number; // Signed offset from road center (AV Express Lane)
  posAlong: number; // Coordinate along travel axis
  speed: number;
  cruiseSpeed: number;
  length: number;
  state: AVState;
  panicTimer: number;
  ledStyle: LEDStyle;
  ledText: string;
  wokeCounted: boolean;
  threadAwardedCooldown: number;
  jumpAwardedCooldown: number;
  noseDip: number;
  x: number;
  y: number;
  z: number;
}

export interface AVFleetUpdateResult {
  newPanics: number;
  passengersWokenDelta: number;
  honkChainCount: number;
  waymoJumpsDelta: number;
  combos: ComboEvent[];
  playerBump: { x: number; z: number; strength: number } | null;
  closestAVDist: number;
}

export class AVFleet {
  private readonly units: AVUnit[] = [];
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpAlign = new THREE.Quaternion();
  private readonly tmpHeading = new THREE.Quaternion();

  // Shared geometries & materials for blazing 60 FPS
  private readonly pearlMat = new THREE.MeshStandardMaterial({
    color: '#eef5fa',
    roughness: 0.18,
    metalness: 0.35,
  });
  private readonly silverMat = new THREE.MeshStandardMaterial({
    color: '#d4e0ec',
    roughness: 0.22,
    metalness: 0.5,
  });
  private readonly glassMat = new THREE.MeshPhysicalMaterial({
    color: '#88d4f0',
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.42,
  });
  private readonly darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#1b2230',
    roughness: 0.6,
    metalness: 0.3,
  });
  private readonly cyanGlowMat = new THREE.MeshBasicMaterial({
    color: 0x2cf6ff,
  });
  private readonly bedMat = new THREE.MeshStandardMaterial({
    color: '#f7f1e3',
    roughness: 0.9,
  });
  private readonly blanketColors = [0xff8c94, 0x91e5f6, 0xffe082, 0xc7a4ff, 0x9de0ad];

  constructor(scene: THREE.Scene) {
    // Spawn 48 autonomous vehicles (40 pods + 8 sleek robo-buses) across the SF grid
    const totalPods = 40;
    const totalBuses = 8;
    const total = totalPods + totalBuses;

    for (let i = 0; i < total; i++) {
      const isBus = i >= totalPods;
      const axis: Axis = i % 2 === 0 ? 'x' : 'z';
      const dir: 1 | -1 = Math.floor(i / 2) % 2 === 0 ? 1 : -1;
      const roadIdx = (i * 3 + (isBus ? 2 : 0)) % ROAD_COORDS.length;
      const roadCoord = ROAD_COORDS[roadIdx];
      // Right-hand AV Express Lane offset (±3.5 from road center)
      const laneOffset = axis === 'z' ? (dir === 1 ? -3.5 : 3.5) : (dir === 1 ? 3.5 : -3.5);
      // Evenly stagger starting positions along road so initial traffic weaves cleanly!
      const posAlong = -180 + ((i * 53) % 360);
      const cruiseSpeed = isBus ? 22 + (i % 3) * 1.5 : 27 + (i % 4) * 2.0;

      const unit = this.createAVMesh(i, isBus, axis, dir, roadCoord, laneOffset, posAlong, cruiseSpeed);
      this.units.push(unit);
      scene.add(unit.root);
    }
  }

  private createAVMesh(
    id: number,
    isBus: boolean,
    axis: Axis,
    dir: 1 | -1,
    roadCoord: number,
    laneOffset: number,
    posAlong: number,
    cruiseSpeed: number
  ): AVUnit {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const len = isBus ? 7.6 : 4.2;
    const wid = isBus ? 2.45 : 2.05;
    const bodyH = isBus ? 1.15 : 0.72;

    // Glossy pearlescent lower pod shell
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(wid, bodyH, len),
      isBus ? this.silverMat : this.pearlMat
    );
    shell.position.y = bodyH * 0.5 + 0.38;
    shell.castShadow = true;
    shell.receiveShadow = true;
    bodyGroup.add(shell);

    // Sleek dark lower skirt
    const skirt = new THREE.Mesh(
      new THREE.BoxGeometry(wid + 0.06, 0.28, len + 0.06),
      this.darkTrimMat
    );
    skirt.position.y = 0.42;
    bodyGroup.add(skirt);

    // Glowing cyan front light bar
    const frontBar = new THREE.Mesh(
      new THREE.BoxGeometry(wid * 0.82, 0.14, 0.08),
      this.cyanGlowMat
    );
    frontBar.position.set(0, 0.78, len * 0.5 + 0.03);
    bodyGroup.add(frontBar);

    // Regenerative brake light bar (rear)
    const brakeMat = new THREE.MeshStandardMaterial({
      color: '#551118',
      emissive: '#ff2442',
      emissiveIntensity: 0.25,
    });
    const rearBar = new THREE.Mesh(
      new THREE.BoxGeometry(wid * 0.84, 0.16, 0.08),
      brakeMat
    );
    rearBar.position.set(0, 0.82, -len * 0.5 - 0.03);
    bodyGroup.add(rearBar);

    // INTERIOR LOUNGER BED + VISIBLY NAPPING PASSENGER!
    const loungeY = bodyH + 0.36;
    const bed = new THREE.Mesh(
      new THREE.BoxGeometry(wid * 0.74, 0.16, len * 0.64),
      this.bedMat
    );
    bed.position.set(0, loungeY, 0);
    bodyGroup.add(bed);

    const blanketMat = new THREE.MeshStandardMaterial({
      color: this.blanketColors[id % this.blanketColors.length],
      roughness: 0.8,
    });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#f2c19d', roughness: 0.7 });

    const passengerCount = isBus ? 2 : 1;
    const passengers: THREE.Group[] = [];
    for (let p = 0; p < passengerCount; p++) {
      const pz = isBus ? (p === 0 ? -1.4 : 1.4) : 0;
      // Jointed pivot at hips so passenger literally bolts upright when woken!
      const pPivot = new THREE.Group();
      pPivot.position.set(0, loungeY + 0.14, pz - 0.15);

      // Torso under pastel blanket
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.28, 1.15), blanketMat);
      torso.position.set(0, 0.08, 0.36);
      pPivot.add(torso);

      // Sleeping head on pillow
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 8), skinMat);
      head.position.set(0, 0.2, 0.98);
      pPivot.add(head);

      bodyGroup.add(pPivot);
      passengers.push(pPivot);
    }

    // Floating camera-facing "! ☕" alert sprite when passenger wakes up!
    const alertMark = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getWokeAlertTexture(),
        transparent: true,
        depthWrite: false,
      })
    );
    alertMark.scale.set(1.9, 0.95, 1);
    alertMark.position.set(0, bodyH + 2.95, 0);
    alertMark.visible = false;
    bodyGroup.add(alertMark);

    // Translucent glass dome canopy so passengers are clearly visible!
    const canopyH = isBus ? 1.15 : 0.88;
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(wid * 0.9, canopyH, len * 0.76),
      this.glassMat
    );
    canopy.position.y = bodyH + 0.38 + canopyH * 0.5;
    bodyGroup.add(canopy);

    // Slim glossy roof cap
    const roofY = bodyH + 0.38 + canopyH;
    const roofCap = new THREE.Mesh(
      new THREE.BoxGeometry(wid * 0.84, 0.12, len * 0.68),
      this.pearlMat
    );
    roofCap.position.y = roofY + 0.04;
    bodyGroup.add(roofCap);

    // Spinning roof Lidar puck + glowing cyan ring + forward scan cone
    const lidarSpin = new THREE.Group();
    lidarSpin.position.set(0, roofY + 0.24, len * 0.14);

    const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.26, 12), this.darkTrimMat);
    const lidarRing = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.055, 6, 16), this.cyanGlowMat);
    lidarRing.rotation.x = Math.PI / 2;
    lidarSpin.add(puck, lidarRing);

    const lidarConeMat = new THREE.MeshBasicMaterial({
      color: 0x2cf6ff,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coneGeo = new THREE.ConeGeometry(2.6, 8.5, 14, 1, true);
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.translate(0, -0.55, 4.4);
    const scanCone = new THREE.Mesh(coneGeo, lidarConeMat);
    lidarSpin.add(scanCone);
    bodyGroup.add(lidarSpin);

    // SINGLE CAMERA-FACING ROOFTOP LED SPRITE (effortlessly readable from chase cam at 1280x720!)
    const initText = CRUISE_MESSAGES[id % CRUISE_MESSAGES.length];
    const ledMat = new THREE.SpriteMaterial({
      map: getAVLedTexture(initText, 'cruise'),
      transparent: true,
      depthWrite: false,
    });
    const ledSprite = new THREE.Sprite(ledMat);
    const signW = isBus ? 5.8 : 4.8;
    const signH = signW * (192 / 1024);
    ledSprite.scale.set(signW, signH, 1);
    ledSprite.position.set(0, roofY + 1.15, 0);
    bodyGroup.add(ledSprite);

    // Sleek recessed wheels
    const wGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.26, 10);
    wGeo.rotateZ(Math.PI / 2);
    const wheelOffsets = isBus ? [-2.4, 0, 2.4] : [-1.3, 1.3];
    for (const wz of wheelOffsets) {
      for (const wx of [-wid * 0.48, wid * 0.48]) {
        const w = new THREE.Mesh(wGeo, this.darkTrimMat);
        w.position.set(wx, 0.38, wz);
        root.add(w);
      }
    }

    const x = axis === 'x' ? posAlong : roadCoord + laneOffset;
    const z = axis === 'z' ? posAlong : roadCoord + laneOffset;
    const y = getTerrainHeight(x, z);

    const unit: AVUnit = {
      id,
      isBus,
      root,
      bodyGroup,
      lidarSpin,
      lidarConeMat,
      brakeMat,
      ledMat,
      ledSprite,
      passengers,
      alertMark,
      axis,
      dir,
      roadCoord,
      laneOffset,
      posAlong,
      speed: cruiseSpeed,
      cruiseSpeed,
      length: len,
      state: 'cruise',
      panicTimer: 0,
      ledStyle: 'cruise',
      ledText: initText,
      wokeCounted: false,
      threadAwardedCooldown: 0,
      jumpAwardedCooldown: 0,
      noseDip: 0,
      x,
      y,
      z,
    };

    this.syncUnitTransform(unit);
    return unit;
  }

  public reset(): void {
    for (const u of this.units) {
      u.state = 'cruise';
      u.panicTimer = 0;
      u.wokeCounted = false;
      u.speed = u.cruiseSpeed;
      u.threadAwardedCooldown = 0;
      u.jumpAwardedCooldown = 0;
      u.noseDip = 0;
      u.alertMark.visible = false;
      for (const p of u.passengers) p.rotation.x = 0;
      this.setLed(u, CRUISE_MESSAGES[u.id % CRUISE_MESSAGES.length], 'cruise');
      u.lidarConeMat.color.setHex(0x2cf6ff);
      u.lidarConeMat.opacity = 0.2;
      u.brakeMat.emissiveIntensity = 0.25;
    }

    // Scripted "Aha!" Opening Moment: stage 4 synchronized AV pods gliding across z=0 right in front of spawn!
    let staged = 0;
    for (const u of this.units) {
      if (u.axis === 'x' && u.roadCoord === 0 && staged < 4) {
        u.dir = staged % 2 === 0 ? 1 : -1;
        u.laneOffset = u.dir === 1 ? 3.5 : -3.5;
        u.posAlong = u.dir === 1 ? -46 - staged * 14 : 46 + staged * 14;
        this.syncUnitTransform(u);
        staged++;
      }
    }
  }

  private setLed(u: AVUnit, text: string, style: LEDStyle): void {
    if (u.ledText === text && u.ledStyle === style) return;
    u.ledText = text;
    u.ledStyle = style;
    u.ledMat.map = getAVLedTexture(text, style);
    u.ledMat.needsUpdate = true;
  }

  public getSnapshots(): AVSnapshot[] {
    return this.units.map((u) => ({
      x: u.x,
      z: u.z,
      panicked: u.state !== 'cruise',
      isBus: u.isBus,
    }));
  }

  public getPanickedCount(): number {
    let n = 0;
    for (const u of this.units) {
      if (u.state !== 'cruise') n++;
    }
    return n;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeed: number,
    honkTriggered: boolean,
    isPlaying: boolean,
    exhaustPanicBonus = 0
  ): AVFleetUpdateResult {
    const result: AVFleetUpdateResult = {
      newPanics: 0,
      passengersWokenDelta: 0,
      honkChainCount: 0,
      waymoJumpsDelta: 0,
      combos: [],
      playerBump: null,
      closestAVDist: 999,
    };

    const HONK_RADIUS = 42;
    const PANIC_PROXIMITY = 13.5 + exhaustPanicBonus;

    // 1. Evaluate Honk, Waymo Jumps & Player Proximity -> Lidar Panic triggers
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.threadAwardedCooldown > 0) u.threadAwardedCooldown -= dt;
      if (u.jumpAwardedCooldown > 0) u.jumpAwardedCooldown -= dt;

      const dx = u.x - playerPos.x;
      const dz = u.z - playerPos.z;
      const distSq = dx * dx + dz * dz;
      const dist = Math.sqrt(distSq);
      if (dist < result.closestAVDist) result.closestAVDist = dist;

      // Trigger Lidar Panic on Honk or close reckless swerve!
      if (isPlaying) {
        // JUMPED OVER AN AV POD! (Bullitt / Crazy Taxi airborne stunt!)
        if (dist < 6.2 && playerPos.y > u.y + 1.9 && u.jumpAwardedCooldown <= 0) {
          u.jumpAwardedCooldown = 5.0;
          u.state = 'panic';
          u.panicTimer = 4.2;
          this.setLed(u, 'PASSENGER WOKE UP :(', 'panic');
          result.waymoJumpsDelta++;
          result.newPanics++;
          result.passengersWokenDelta += u.isBus ? 3 : 1;
          result.combos.push({
            title: 'JUMPED A WAYMO!!',
            points: 1000,
            accent: 'gold',
          });
        }

        const hitByHonk = honkTriggered && dist < HONK_RADIUS;
        const hitBySwerve = dist < PANIC_PROXIMITY && Math.abs(playerSpeed) > 6 && playerPos.y < u.y + 2.0;

        if (hitByHonk || hitBySwerve) {
          const wasCalm = u.state === 'cruise';
          u.state = 'panic';
          u.panicTimer = hitByHonk ? 4.0 : 2.6;
          if (wasCalm) {
            result.newPanics++;
            if (!u.wokeCounted) {
              u.wokeCounted = true;
              result.passengersWokenDelta += u.isBus ? 3 : 1;
            }
            const msg = PANIC_MESSAGES[(u.id + Math.floor(performance.now() / 130)) % PANIC_MESSAGES.length];
            this.setLed(u, msg, 'panic');
            // Only award Honk Yield Chain for NEWLY panicked AVs (no parked score farming!)
            if (hitByHonk) {
              result.honkChainCount++;
            }
          }
        }

        // Thread-the-Needle combo: zooming past a fast-moving AV within tight gap without crashing!
        if (
          dist > 3.6 &&
          dist < 6.8 &&
          playerPos.y < u.y + 2.0 &&
          Math.abs(playerSpeed) > 22 &&
          u.speed > 14 &&
          u.threadAwardedCooldown <= 0
        ) {
          u.threadAwardedCooldown = 4.5;
          result.combos.push({
            title: 'THREAD THE NEEDLE!',
            points: 350,
            accent: 'cyan',
          });
        }

        // Soft physical collision between player hatchback and AV pod (skip when jumping over it!)
        const minRad = u.isBus ? 3.5 : 2.65;
        if (dist < minRad && dist > 0.001 && playerPos.y < u.y + 1.8) {
          const nx = -dx / dist;
          const nz = -dz / dist;
          result.playerBump = { x: nx, z: nz, strength: 11 };
          u.state = 'panic';
          u.panicTimer = 4.2;
          this.setLed(u, 'FILING DMV REPORT', 'panic');
        }
      }
    }

    if (result.honkChainCount >= 2) {
      result.combos.push({
        title: `HONK YIELD CHAIN x${result.honkChainCount}!`,
        points: result.honkChainCount * 200,
        accent: 'gold',
      });
    }

    // 2. Coordinated Fleet Movement, Intersection Reservation & Polite Ripple-Braking!
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      let targetSpeed = u.cruiseSpeed;

      // Decay panic state back to cruise
      if (u.panicTimer > 0) {
        u.panicTimer -= dt;
        if (u.panicTimer <= 0) {
          u.state = 'cruise';
          u.wokeCounted = false;
          this.setLed(u, CRUISE_MESSAGES[u.id % CRUISE_MESSAGES.length], 'cruise');
        }
      }

      if (u.state === 'panic') {
        targetSpeed = 0; // Ultra-polite regenerative full stop!
      } else {
        // Check same-lane vehicle ahead -> Polite Ripple-Braking!
        for (let j = 0; j < this.units.length; j++) {
          if (i === j) continue;
          const other = this.units[j];
          if (
            other.axis === u.axis &&
            other.dir === u.dir &&
            other.roadCoord === u.roadCoord
          ) {
            const gap = (other.posAlong - u.posAlong) * u.dir;
            const minGap = (u.length + other.length) * 0.5 + 9.5;
            if (gap > 0 && gap < minGap + 14) {
              if (other.speed < u.cruiseSpeed * 0.55) {
                // Ripple brake behind panicked AV!
                targetSpeed = Math.min(targetSpeed, gap < minGap ? 0 : other.speed * 0.9);
                if (u.state === 'cruise' && gap < minGap + 6) {
                  u.state = 'warn';
                  u.panicTimer = 1.6;
                  this.setLed(u, 'YIELDING FOR SAFETY', 'warn');
                }
              } else if (gap < minGap) {
                targetSpeed = Math.min(targetSpeed, other.speed);
              }
            }
          }
        }

        // Coordinated Intersection Reservation (AVs subtly modulate speed by ±18% to weave cleanly with inches to spare — never stopping!)
        if (targetSpeed > 8) {
          const nearestCross = Math.round(u.posAlong / 64) * 64;
          const distToCross = (nearestCross - u.posAlong) * u.dir;
          if (distToCross > 2 && distToCross < 26) {
            for (let j = 0; j < this.units.length; j++) {
              const other = this.units[j];
              if (other.axis === u.axis) continue;
              // Check if other AV is heading toward the exact same intersection
              if (Math.abs(other.roadCoord - nearestCross) > 10) continue;
              const otherDist = (u.roadCoord - other.posAlong) * other.dir;
              if (otherDist > -4 && otherDist < 24) {
                // Compare arrival times; later/higher-id AV trims speed slightly so they weave cleanly!
                const myETA = distToCross / Math.max(8, u.speed);
                const otherETA = otherDist / Math.max(8, other.speed);
                if (Math.abs(myETA - otherETA) < 0.42 && u.id > other.id) {
                  targetSpeed = u.cruiseSpeed * 0.72;
                }
              }
            }
          }
        }
      }

      // Smooth regenerative acceleration / hard polite braking
      const rate = targetSpeed < u.speed ? 48 : 16;
      const prevSpeed = u.speed;
      if (u.speed < targetSpeed) {
        u.speed = Math.min(targetSpeed, u.speed + rate * dt);
      } else {
        u.speed = Math.max(targetSpeed, u.speed - rate * dt);
      }

      const brakingHard = prevSpeed - u.speed > 12 * dt || (u.state === 'panic' && u.speed < 4);
      u.noseDip = THREE.MathUtils.lerp(u.noseDip, brakingHard ? 0.08 : 0, Math.min(1, dt * 10));
      u.bodyGroup.rotation.x = u.noseDip;

      // Advance along road and wrap seamlessly around SF grid edges
      u.posAlong += u.dir * u.speed * dt;
      if (u.posAlong > 204) u.posAlong = -204;
      if (u.posAlong < -204) u.posAlong = 204;

      // Visual state feedback: Lidar cone color, brake bar, AND woken passengers bolting upright!
      u.lidarSpin.rotation.y += dt * (u.state === 'panic' ? 9.5 : 3.2);
      const targetSitUp = u.state === 'panic' ? -1.15 : u.state === 'warn' ? -0.45 : 0;
      for (const p of u.passengers) {
        p.rotation.x = THREE.MathUtils.lerp(p.rotation.x, targetSitUp, Math.min(1, dt * 11));
      }
      u.alertMark.visible = u.state === 'panic';
      if (u.state === 'panic') {
        const flash = Math.sin(performance.now() * 0.022) > 0;
        u.lidarConeMat.color.setHex(flash ? 0xff2b4a : 0xffaa2b);
        u.lidarConeMat.opacity = 0.42;
        u.brakeMat.emissiveIntensity = 2.6;
        u.alertMark.position.y = (u.isBus ? 4.6 : 4.0) + Math.sin(performance.now() * 0.018) * 0.16;
      } else if (u.state === 'warn') {
        u.lidarConeMat.color.setHex(0xffbe3d);
        u.lidarConeMat.opacity = 0.3;
        u.brakeMat.emissiveIntensity = 1.6;
      } else {
        u.lidarConeMat.color.setHex(0x2cf6ff);
        u.lidarConeMat.opacity = 0.18;
        u.brakeMat.emissiveIntensity = 0.25;
      }

      this.syncUnitTransform(u);
    }

    return result;
  }

  private syncUnitTransform(u: AVUnit): void {
    u.x = u.axis === 'x' ? u.posAlong : u.roadCoord + u.laneOffset;
    u.z = u.axis === 'z' ? u.posAlong : u.roadCoord + u.laneOffset;
    u.y = getTerrainHeight(u.x, u.z);
    u.root.position.set(u.x, u.y, u.z);

    let yaw = 0;
    if (u.axis === 'z') {
      yaw = u.dir === 1 ? 0 : Math.PI;
    } else {
      yaw = u.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
    }

    getTerrainNormal(u.x, u.z, this.tmpNormal);
    this.tmpAlign.setFromUnitVectors(this.tmpUp, this.tmpNormal);
    this.tmpHeading.setFromAxisAngle(this.tmpUp, yaw);
    u.root.quaternion.copy(this.tmpAlign).multiply(this.tmpHeading);
  }
}
