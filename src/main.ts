import './style.css';
import * as THREE from 'three';
import type { CameraMode, GameMode, InputState, RunStats } from './types';
import { buildCity } from './world/city';
import { CheckpointManager } from './world/checkpoints';
import { NavigationGPS } from './world/gps';
import { getTerrainHeight } from './world/terrain';
import { EffectsPool } from './physics/effects';
import { PlayerCar } from './physics/playerCar';
import { AVFleet } from './ai/avFleet';
import { ComplianceDrone } from './ai/complianceDrone';
import { ProceduralAudio } from './audio/synth';
import { GameHUD } from './ui/hud';

const INITIAL_PERMIT_SECONDS = 150; // 2:30 full SF run

class LastHumanDriverGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunLight: THREE.DirectionalLight;

  private readonly city: ReturnType<typeof buildCity>;
  private readonly checkpoints: CheckpointManager;
  private readonly gps: NavigationGPS;
  private readonly effects: EffectsPool;
  private readonly player: PlayerCar;
  private readonly avFleet: AVFleet;
  private readonly drone: ComplianceDrone;
  private readonly audio: ProceduralAudio;
  private readonly hud: GameHUD;

  private mode: GameMode = 'title';
  private cameraMode: CameraMode = 'chase';
  private stats: RunStats = this.createFreshStats();
  private input: InputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: false,
    boost: false,
    honk: false,
    honkJustPressed: false,
  };

  private camPos = new THREE.Vector3();
  private camLookAt = new THREE.Vector3();
  private camShake = 0;
  private titleOrbitAngle = 0.6;
  private lastTime = performance.now();
  private elapsed = 0;
  private fpsSamples: number[] = [];
  private currentFps = 60;
  private hasHonkedOnce = false;
  private honkCooldown = 0;
  private droneSpeedCap = 1.0;
  private prevForward = false;
  private prevHandbrake = false;
  private mediaRecorder: MediaRecorder | null = null;
  private recordChunks: BlobPart[] = [];
  private recordSecondsLeft = 0;

  private readonly dispatchLines = {
    honk: [
      'Unit 19 reports: 2004 hatchback using horn emotionally.',
      'Multiple passengers 1-starred the entire Embarcadero.',
      'Reminder: acoustic honking was deprecated in SFOS v14.',
      'Unit 402 requesting emotional support lidar recalibration.',
    ],
    jump: [
      'AIRSPACE VIOLATION: Unlicensed sourdough airborne over Market St!',
      'Passenger woke up mid-nap to see a rusty muffler overhead.',
      'Unit 88 filing FAA complaint against a 2004 teal hatchback.',
    ],
    drone: [
      'DMV Compliance Drone locking Remote Override Beam — drift or honk to break!',
      'Speed Governor engaging. Please surrender your steering wheel calmly.',
    ],
    shaken: [
      'Compliance Drone lost lock! Legacy driver executed illegal handbrake jazz.',
      'Drone telemetry confused by manual transmission energy.',
    ],
    crash: [
      'Thermal alert: artisanal sourdough crust stability compromised.',
      'Unit 12 recommends deep breaths and a whisper-quiet Robo-Bus.',
    ],
  };

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#f0b688', 0.00175);

    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.5,
      1900
    );

    // Golden-Hour San Francisco Lighting
    const hemi = new THREE.HemisphereLight('#8dc4ff', '#6b4d3e', 0.92);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#ffd194', 2.4);
    this.sunLight.position.set(-140, 110, -90);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 110;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Build stylized Golden-Hour SF World, Player Car, AV Fleet, Compliance Drone & Audio
    this.city = buildCity(this.scene);
    this.checkpoints = new CheckpointManager(this.scene);
    this.gps = new NavigationGPS(this.scene);
    this.effects = new EffectsPool(this.scene);
    this.player = new PlayerCar(this.scene);
    this.avFleet = new AVFleet(this.scene);
    this.drone = new ComplianceDrone(this.scene);
    this.audio = new ProceduralAudio();

    this.hud = new GameHUD({
      onStart: () => this.startGame(),
      onRestart: () => this.restartGame(),
      onToggleCamera: () => this.cycleCamera(),
      onToggleExhaust: () => this.cycleExhaust(),
      onToggleRecord: () => this.toggleRecordClip(),
      onToggleMute: () => this.toggleMute(),
    });
    this.hud.setMode('title');

    this.bindEvents();
    this.exposeTelemetry();

    requestAnimationFrame((t) => this.loop(t));
  }

  private createFreshStats(): RunStats {
    return {
      score: 0,
      passengersWoken: 0,
      airtimeSeconds: 0,
      peakAirtimeSeconds: 0,
      elapsedRunSeconds: 0,
      cleanThreads: 0,
      waymoJumps: 0,
      maxHonkChain: 0,
      driftScore: 0,
      sourdoughTemp: 100,
      politenessViolation: 0,
      checkpointsCompleted: 0,
      timeRemaining: INITIAL_PERMIT_SECONDS,
      won: false,
      droneActive: false,
      droneLock: 0,
      droneOutrunProgress: 0,
      comboMultiplier: 1,
      comboTimer: 0,
    };
  }

  private pickDispatch(category: keyof LastHumanDriverGame['dispatchLines']): void {
    const arr = this.dispatchLines[category];
    const line = arr[Math.floor(Math.random() * arr.length)];
    this.hud.setDispatchMessage(line);
  }

  private awardStunt(title: string, basePoints: number, accent: 'gold' | 'cyan' | 'coral' | 'lime'): void {
    const mult = this.stats.comboMultiplier;
    const pts = Math.round(basePoints * mult);
    this.stats.score += pts;
    this.stats.comboMultiplier = Math.min(5, this.stats.comboMultiplier + 1);
    this.stats.comboTimer = 1.0;
    this.hud.pushCombo({
      title: mult > 1 ? `${title} (${mult}×)` : title,
      points: pts,
      accent,
    });
  }

  public startGame(): void {
    this.audio.init();
    this.mode = 'playing';
    this.stats = this.createFreshStats();
    this.player.reset();
    this.checkpoints.reset();
    this.effects.reset();
    this.avFleet.reset();
    this.drone.setActive(false);
    this.droneSpeedCap = 1.0;
    this.hasHonkedOnce = false;
    this.honkCooldown = 0;
    this.player.setHoodView(this.cameraMode === 'hood');
    this.audio.setIntense(false);
    this.hud.setMode('playing');
    this.hud.setHonkPromptVisible(true);
    this.hud.setDispatchMessage('Follow the golden 3D arrow & road chevrons to Ferry Building!');
    this.hud.showBanner('DELIVERY 1: FERRY BUILDING — FOLLOW THE GOLDEN ARROW!', 2400);

    // Snap chase camera cleanly behind hatchback
    const back = this.player.getForwardVector().multiplyScalar(-12);
    this.camPos.copy(this.player.position).add(back).add(new THREE.Vector3(0, 6.5, 0));
    this.camLookAt.copy(this.player.position);
  }

  public restartGame(): void {
    this.startGame();
  }

  private cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'hood', 'orbit'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[idx];
    this.player.setHoodView(this.cameraMode === 'hood');
    this.hud.setCameraLabel(this.cameraMode);
  }

  private cycleExhaust(): void {
    this.audio.init();
    const next = this.audio.cycleExhaustMode();
    this.hud.setExhaustLabel(next);
    const toast =
      next === 'ferrari'
        ? 'EXHAUST: FERRARI V12 — 9,000 RPM SHRIEK!'
        : next === 'lambo'
          ? 'EXHAUST: LAMBO V10 — ODD-FIRING CRACKLE POPS!'
          : "EXHAUST: CIVIC '04 — ORIGINAL 4-CYL RATTLE";
    if (this.mode === 'playing') {
      this.hud.showBanner(toast, 1700);
    }
  }

  private toggleMute(): void {
    this.audio.init();
    const muted = this.audio.toggleMute();
    this.hud.setMuteLabel(muted);
  }

  private toggleRecordClip(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      this.mediaRecorder.stop();
      return;
    }
    this.audio.init();
    const canvas = this.renderer.domElement;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      this.hud.showBanner('BROWSER RECORDING UNSUPPORTED — USE CMD+SHIFT+5', 2200);
      return;
    }

    const videoStream = canvas.captureStream(60);
    const audioStream = this.audio.getAudioStream();
    const combined = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...(audioStream ? audioStream.getAudioTracks() : []),
    ]);

    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';

    this.recordChunks = [];
    this.mediaRecorder = new MediaRecorder(combined, {
      mimeType: mime,
      videoBitsPerSecond: 6_000_000,
    });
    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) this.recordChunks.push(ev.data);
    };
    this.mediaRecorder.onstop = () => {
      const blob = new Blob(this.recordChunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'last-human-driver-20s.webm';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      this.recordSecondsLeft = 0;
      this.hud.setRecordLabel(false);
      this.hud.showBanner('20s CLIP DOWNLOADED! (last-human-driver-20s.webm)', 2400);
    };

    this.recordSecondsLeft = 20;
    this.hud.setRecordLabel(true, 20);
    this.mediaRecorder.start(250);
    this.hud.showBanner('RECORDING 20s CLIP (60 FPS + AUDIO)!', 1600);
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }

      if (this.mode === 'title' && (code === 'Space' || code === 'Enter')) {
        this.startGame();
        return;
      }
      if (this.mode === 'finished' && (code === 'Space' || code === 'Enter' || code === 'KeyR')) {
        this.restartGame();
        return;
      }

      if (code === 'KeyW' || code === 'ArrowUp') this.input.forward = true;
      if (code === 'KeyS' || code === 'ArrowDown') this.input.backward = true;
      if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = true;
      if (code === 'KeyD' || code === 'ArrowRight') this.input.right = true;
      if (code === 'Space') this.input.handbrake = true;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.input.boost = true;

      if (code === 'KeyH') {
        if (!this.input.honk) {
          this.input.honkJustPressed = true;
        }
        this.input.honk = true;
      }
      if (code === 'KeyC' && !e.repeat) this.cycleCamera();
      if (code === 'KeyV' && !e.repeat) this.cycleExhaust();
      if (code === 'KeyM' && !e.repeat) this.toggleMute();
      if (code === 'KeyR' && !e.repeat && this.mode === 'playing') this.restartGame();
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') this.input.forward = false;
      if (code === 'KeyS' || code === 'ArrowDown') this.input.backward = false;
      if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = false;
      if (code === 'KeyD' || code === 'ArrowRight') this.input.right = false;
      if (code === 'Space') this.input.handbrake = false;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.input.boost = false;
      if (code === 'KeyH') this.input.honk = false;
    });
  }

  private finishRun(won: boolean): void {
    this.mode = 'finished';
    this.stats.won = won;
    if (won) {
      // Sourdough Freshness Bonus + Time Bonus
      const freshnessBonus = Math.round(this.stats.sourdoughTemp * 12);
      const timeBonus = Math.round(this.stats.timeRemaining * 15);
      this.stats.score += freshnessBonus + timeBonus;
    }
    this.audio.setIntense(false);
    this.hud.showDMVCard(this.stats);
  }

  private loop(now: number): void {
    requestAnimationFrame((t) => this.loop(t));

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    // Rolling FPS meter
    this.fpsSamples.push(1 / dt);
    if (this.fpsSamples.length > 30) this.fpsSamples.shift();
    this.currentFps = Math.round(
      this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
    );

    const isPlaying = this.mode === 'playing';

    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      this.recordSecondsLeft -= dt;
      this.hud.setRecordLabel(true, Math.max(0, this.recordSecondsLeft));
      if (this.recordSecondsLeft <= 0) {
        this.mediaRecorder.stop();
      }
    }

    // 1. Update animated SF Bay water
    this.city.updateWater(this.elapsed);

    // 2. Player physics & visual effects (with 1.2s Honk cooldown to prevent score farming!)
    if (this.honkCooldown > 0) this.honkCooldown = Math.max(0, this.honkCooldown - dt);
    const honkNow = isPlaying && this.input.honkJustPressed && this.honkCooldown <= 0;
    this.input.honkJustPressed = false;
    if (honkNow) {
      this.honkCooldown = 1.2;
      if (!this.hasHonkedOnce) {
        this.hasHonkedOnce = true;
        this.hud.setHonkPromptVisible(false);
      }
      this.effects.triggerHonkWave(
        this.player.position.x,
        this.player.position.y,
        this.player.position.z
      );
      this.camShake = Math.max(this.camShake, 0.25);
    }

    const pEvents = this.player.update(
      dt,
      this.input,
      this.effects,
      this.stats.sourdoughTemp,
      isPlaying,
      this.droneSpeedCap
    );

    if (isPlaying) {
      // Timer, gentle sourdough cooling & combo multiplier decay
      this.stats.timeRemaining -= dt;
      this.stats.elapsedRunSeconds += dt;
      this.stats.sourdoughTemp = Math.max(0, this.stats.sourdoughTemp - dt * 0.28);
      if (this.stats.comboTimer > 0) {
        this.stats.comboTimer = Math.max(0, this.stats.comboTimer - dt * 0.19);
        if (this.stats.comboTimer === 0) {
          this.stats.comboMultiplier = 1;
        }
      }

      if (pEvents.rampLaunched) {
        this.audio.playCheckpointFanfare(false);
        this.pickDispatch('jump');
      }
      if (pEvents.landedImpact > 0) {
        this.camShake = Math.max(this.camShake, pEvents.landedImpact * 0.65);
        this.audio.playLandingThud(pEvents.landedImpact);
      }
      if (pEvents.airtimeAward > 0) {
        this.stats.airtimeSeconds += pEvents.airtimeAward;
        if (pEvents.airtimeAward > this.stats.peakAirtimeSeconds) {
          this.stats.peakAirtimeSeconds = pEvents.airtimeAward;
        }
        this.awardStunt(
          `HILLTOP AIRTIME ${pEvents.airtimeAward.toFixed(1)}s!`,
          Math.round(pEvents.airtimeAward * 420),
          'gold'
        );
      }
      if (pEvents.driftDeltaScore > 0) {
        this.stats.driftScore += pEvents.driftDeltaScore;
        this.awardStunt('HANDBRAKE DRIFT!', pEvents.driftDeltaScore, 'lime');
      }
      if (pEvents.crashIntensity > 0) {
        this.camShake = Math.max(this.camShake, pEvents.crashIntensity * 0.8);
        this.stats.sourdoughTemp = Math.max(
          0,
          this.stats.sourdoughTemp - pEvents.crashIntensity * 8
        );
        this.audio.playLandingThud(pEvents.crashIntensity * 0.9);
        if (pEvents.crashIntensity > 0.4) this.pickDispatch('crash');
      }
    }

    // 3. Update 48-Vehicle AV Fleet AI & Lidar Panic (supercar exhaust revs widen AV panic radius!)
    const exhaustMode = this.audio.getExhaustMode();
    const exhaustPanicBonus =
      isPlaying && this.player.rpm > 0.55 && (this.input.forward || this.input.boost)
        ? exhaustMode === 'lambo'
          ? 7.0
          : exhaustMode === 'ferrari'
            ? 5.5
            : 0
        : 0;

    // Lambo V10 overrun exhaust crackle pops + tailpipe flame puffs on throttle lift-off or handbrake > 50% RPM!
    const liftedThrottle = this.prevForward && !this.input.forward;
    const hitHandbrake = !this.prevHandbrake && this.input.handbrake;
    this.prevForward = this.input.forward;
    this.prevHandbrake = this.input.handbrake;

    if (
      isPlaying &&
      exhaustMode === 'lambo' &&
      this.player.rpm > 0.5 &&
      (liftedThrottle || hitHandbrake)
    ) {
      this.audio.triggerOverrunPops(() => {
        const tip = this.player.getTailpipePosition();
        const fwd = this.player.getForwardVector();
        this.effects.spawnExhaustFlame(tip.x, tip.y, tip.z, fwd.x, fwd.z);
      });
    }

    const avResult = this.avFleet.update(
      dt,
      this.player.position,
      this.player.speed,
      honkNow,
      isPlaying,
      exhaustPanicBonus
    );

    if (isPlaying) {
      if (avResult.newPanics > 0) {
        this.audio.playAVChime();
        this.stats.passengersWoken += avResult.passengersWokenDelta;
        this.stats.politenessViolation = Math.min(
          100,
          this.stats.politenessViolation + avResult.newPanics * 11
        );
        if (honkNow) this.pickDispatch('honk');
      }
      if (avResult.waymoJumpsDelta > 0) {
        this.stats.waymoJumps += avResult.waymoJumpsDelta;
        this.pickDispatch('jump');
      }
      if (avResult.honkChainCount > this.stats.maxHonkChain) {
        this.stats.maxHonkChain = avResult.honkChainCount;
      }
      for (const c of avResult.combos) {
        if (c.title.includes('THREAD')) this.stats.cleanThreads++;
        this.awardStunt(c.title, c.points, c.accent);
      }
      if (avResult.playerBump) {
        this.player.applyAVBump(
          avResult.playerBump.x,
          avResult.playerBump.z,
          avResult.playerBump.strength
        );
        this.stats.sourdoughTemp = Math.max(0, this.stats.sourdoughTemp - 6);
        this.stats.politenessViolation = Math.min(100, this.stats.politenessViolation + 16);
        this.camShake = Math.max(this.camShake, 0.55);
        this.audio.playLandingThud(0.8);
      }

      // Politeness Violation Meter & Compliance Drone!
      if (this.stats.politenessViolation >= 100 && !this.stats.droneActive) {
        this.stats.droneActive = true;
        this.drone.setActive(true, this.player.position);
        this.hud.showBanner('DMV COMPLIANCE DRONE! DRIFT OR HONK TO BREAK LOCK!', 2600);
        this.pickDispatch('drone');
        this.awardStunt('PUBLIC MENACE BONUS!', 500, 'coral');
      }
      if (this.stats.droneActive) {
        this.stats.politenessViolation = Math.max(0, this.stats.politenessViolation - dt * 4.5);
        if (this.stats.politenessViolation <= 18) {
          this.stats.droneActive = false;
          this.drone.setActive(false);
          this.droneSpeedCap = 1.0;
        }
      } else {
        this.stats.politenessViolation = Math.max(0, this.stats.politenessViolation - dt * 2.4);
      }

      // 4. Checkpoint Delivery Progression
      const completed = this.checkpoints.update(dt, this.player.position);
      if (completed) {
        this.stats.checkpointsCompleted++;
        const isFinal = this.checkpoints.getCurrent() === null;
        this.audio.playCheckpointFanfare(isFinal);
        const cpScore = 1000 + Math.round(this.stats.sourdoughTemp * 5);
        this.stats.score += cpScore;
        this.stats.timeRemaining += completed.bonusTime;

        if (isFinal) {
          this.finishRun(true);
        } else {
          const next = this.checkpoints.getCurrent()!;
          this.hud.showBanner(
            `${completed.name} DELIVERED! +${completed.bonusTime}s -> NEXT: ${next.name}`,
            2600
          );
          this.hud.pushCombo({
            title: `${completed.name} DROP!`,
            points: cpScore,
            accent: 'gold',
          });
          // Intensify synth-funk soundtrack on final checkpoint!
          if (this.checkpoints.getIndex() === this.checkpoints.getTotal() - 1) {
            this.audio.setIntense(true);
          }
        }
      }

      if (this.stats.timeRemaining <= 0 && this.mode === 'playing') {
        this.stats.timeRemaining = 0;
        this.finishRun(false);
      }
    }

    // 5. Effects, Crazy Taxi 3D GPS Arrow & Polite SFMTA Compliance Drone
    this.effects.update(dt);
    this.gps.update(dt, this.player.position, this.checkpoints.getCurrent(), isPlaying);
    const droneRes = this.drone.update(
      dt,
      this.player.position,
      this.player.speed,
      pEvents.isDrifting,
      !this.player.grounded,
      honkNow
    );
    this.stats.droneLock = droneRes.lockPercent;
    this.stats.droneOutrunProgress = droneRes.outrunProgress;
    this.droneSpeedCap = droneRes.speedGovernorActive ? 0.68 : 1.0;

    if (isPlaying && droneRes.clearedHeat) {
      this.stats.droneActive = false;
      this.stats.politenessViolation = 0;
      this.droneSpeedCap = 1.0;
      this.audio.playCheckpointFanfare(false);
      this.awardStunt('UNGOVERNABLE!', 1000, 'gold');
      this.hud.showBanner('SFMTA DRONE OUTRUN! +1,000 UNGOVERNABLE!', 2400);
      this.pickDispatch('shaken');
    } else if (isPlaying && droneRes.shakenOff) {
      this.awardStunt('SHAKEN OFF DRONE!', 600, 'cyan');
      this.pickDispatch('shaken');
    }

    // 6. Procedural Web Audio Continuous Update (3-mode Exhaust Synthesizer + SFX + Groove)
    this.audio.updateContinuous(
      dt,
      this.player.rpm,
      this.player.gear,
      this.input.forward,
      pEvents.isBoosting,
      pEvents.isDrifting,
      isPlaying && this.input.honk,
      avResult.closestAVDist,
      isPlaying
    );

    // 7. Keep crisp shadow frustum centered on player
    this.sunLight.position.set(
      this.player.position.x - 110,
      this.player.position.y + 95,
      this.player.position.z - 80
    );
    this.sunLight.target.position.copy(this.player.position);

    // 8. Dynamic Camera System (Title Live Orbit / Chase / Hood / Cinematic Orbit)
    this.updateCamera(dt, pEvents.isBoosting);

    // 9. Update HUD
    if (isPlaying) {
      this.hud.update(
        this.stats,
        this.player.getMph(),
        this.player.gear,
        this.player.rpm,
        pEvents.isBoosting,
        pEvents.isDrifting,
        this.input.honk,
        this.player.position.x,
        this.player.position.z,
        this.player.heading,
        this.checkpoints.getCurrent(),
        this.checkpoints.getIndex(),
        this.checkpoints.getTotal(),
        this.avFleet.getSnapshots()
      );
    }

    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(dt: number, boosting: boolean): void {
    this.camShake = Math.max(0, this.camShake - dt * 2.2);

    if (this.mode === 'title') {
      // Live 3D Title Screen: Cinematic orbit overlooking central SF intersection + idling hatchback!
      this.titleOrbitAngle += dt * 0.22;
      const focusX = 0;
      const focusZ = 22;
      const focusY = getTerrainHeight(focusX, focusZ) + 4;
      const rad = 46;
      this.camera.position.set(
        focusX + Math.sin(this.titleOrbitAngle) * rad,
        focusY + 18 + Math.sin(this.titleOrbitAngle * 0.7) * 3,
        focusZ + Math.cos(this.titleOrbitAngle) * rad
      );
      this.camera.lookAt(focusX, focusY, focusZ - 14);
      return;
    }

    const fwd = this.player.getForwardVector();
    const targetFov = boosting ? 74 : 62 + Math.min(6, Math.abs(this.player.speed) * 0.14);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'hood') {
      // Positioned cleanly behind the windshield frame & wobbling pine-tree air freshener, looking over the dented teal hood!
      const localEye = new THREE.Vector3(0, 1.88, -0.05);
      const localLook = new THREE.Vector3(0, 1.56, 22);
      localEye.applyQuaternion(this.player.root.quaternion).add(this.player.position);
      localLook.applyQuaternion(this.player.root.quaternion).add(this.player.position);
      this.camera.position.copy(localEye);
      this.camera.lookAt(localLook);
      return;
    }

    if (this.cameraMode === 'orbit') {
      this.titleOrbitAngle += dt * 0.65;
      const r = 15;
      this.camera.position.set(
        this.player.position.x + Math.sin(this.titleOrbitAngle) * r,
        this.player.position.y + 7.5,
        this.player.position.z + Math.cos(this.titleOrbitAngle) * r
      );
      this.camera.lookAt(
        this.player.position.x,
        this.player.position.y + 1.5,
        this.player.position.z
      );
      return;
    }

    // Default: Dynamic Third-Person Chase Cam
    const speedDist = 11.4 + Math.min(2.6, Math.abs(this.player.speed) * 0.05);
    const desiredPos = new THREE.Vector3(
      this.player.position.x - fwd.x * speedDist,
      this.player.position.y + 5.2,
      this.player.position.z - fwd.z * speedDist
    );
    // Keep camera smoothly above steep SF hills
    const minGround = getTerrainHeight(desiredPos.x, desiredPos.z) + 2.4;
    if (desiredPos.y < minGround) desiredPos.y = minGround;

    this.camPos.lerp(desiredPos, Math.min(1, dt * 7.5));

    const desiredLook = new THREE.Vector3(
      this.player.position.x + fwd.x * 7.5,
      this.player.position.y + 2.1,
      this.player.position.z + fwd.z * 7.5
    );
    this.camLookAt.lerp(desiredLook, Math.min(1, dt * 11));

    const sx = (Math.random() - 0.5) * this.camShake;
    const sy = (Math.random() - 0.5) * this.camShake;
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLookAt);
  }

  private exposeTelemetry(): void {
    (window as unknown as Record<string, unknown>).__LHD__ = {
      getState: () => ({
        mode: this.mode,
        cameraMode: this.cameraMode,
        fps: this.currentFps,
        playerPos: {
          x: Number(this.player.position.x.toFixed(2)),
          y: Number(this.player.position.y.toFixed(2)),
          z: Number(this.player.position.z.toFixed(2)),
        },
        mph: this.player.getMph(),
        panickedAVs: this.avFleet.getPanickedCount(),
        checkpointIndex: this.checkpoints.getIndex(),
        stats: { ...this.stats },
      }),
    };
  }
}

new LastHumanDriverGame();
