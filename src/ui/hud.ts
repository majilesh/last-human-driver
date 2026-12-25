import type {
  AVSnapshot,
  CameraMode,
  CheckpointDef,
  ComboEvent,
  ExhaustMode,
  GameMode,
  RunStats,
} from '../types';
import { ROAD_COORDS, WORLD_BOUND } from '../world/terrain';

export interface HudCallbacks {
  onStart: () => void;
  onRestart: () => void;
  onToggleCamera: () => void;
  onToggleExhaust: () => void;
  onToggleRecord: () => void;
  onToggleMute: () => void;
}

export class GameHUD {
  private readonly titleOverlay = document.getElementById('title-overlay')!;
  private readonly hudEl = document.getElementById('hud')!;
  private readonly dmvOverlay = document.getElementById('dmv-overlay')!;

  private readonly timerEl = document.getElementById('hud-timer')!;
  private readonly scoreEl = document.getElementById('hud-score')!;
  private readonly multBadgeEl = document.getElementById('hud-mult-badge')!;
  private readonly multFillEl = document.getElementById('hud-mult-fill')!;
  private readonly honkPromptEl = document.getElementById('honk-prompt')!;
  private readonly dispatchTextEl = document.getElementById('dispatch-text')!;
  private readonly cpStepEl = document.getElementById('hud-checkpoint-step')!;
  private readonly cpNameEl = document.getElementById('hud-checkpoint-name')!;
  private readonly cpDistEl = document.getElementById('hud-checkpoint-dist')!;
  private readonly compassArrowEl = document.getElementById('compass-arrow')!;

  private readonly politenessWrap = document.getElementById('politeness-wrap')!;
  private readonly politenessFill = document.getElementById('politeness-fill')!;
  private readonly politenessStatus = document.getElementById('politeness-status')!;

  private readonly sourdoughPctEl = document.getElementById('hud-sourdough-pct')!;
  private readonly sourdoughStateEl = document.getElementById('hud-sourdough-state')!;
  private readonly sourdoughFill = document.getElementById('sourdough-fill')!;

  private readonly speedEl = document.getElementById('hud-speed')!;
  private readonly gearEl = document.getElementById('hud-gear')!;
  private readonly rpmFill = document.getElementById('hud-rpm-fill')!;
  private readonly pillBoost = document.getElementById('pill-boost')!;
  private readonly pillDrift = document.getElementById('pill-drift')!;
  private readonly pillHonk = document.getElementById('pill-honk')!;

  private readonly btnCam = document.getElementById('btn-cam')!;
  private readonly btnExhaust = document.getElementById('btn-exhaust')!;
  private readonly btnRec = document.getElementById('btn-rec')!;
  private readonly btnMute = document.getElementById('btn-mute')!;
  private readonly comboFeed = document.getElementById('combo-feed')!;
  private readonly bannerToast = document.getElementById('banner-toast')!;

  private readonly minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  private readonly minimapCtx = this.minimapCanvas.getContext('2d')!;

  private toastTimer: number | null = null;
  private lastCitationData: {
    grade: string;
    gradeLabel: string;
    verdict: string;
    citationNum: string;
    stats: RunStats;
  } | null = null;

  constructor(callbacks: HudCallbacks) {
    document.getElementById('start-btn')!.addEventListener('click', callbacks.onStart);
    document.getElementById('play-again-btn')!.addEventListener('click', callbacks.onRestart);
    document.getElementById('btn-restart')!.addEventListener('click', callbacks.onRestart);
    document.getElementById('download-citation-btn')!.addEventListener('click', () => {
      this.downloadCitationPNG();
    });
    this.btnCam.addEventListener('click', callbacks.onToggleCamera);
    this.btnExhaust.addEventListener('click', callbacks.onToggleExhaust);
    this.btnRec.addEventListener('click', callbacks.onToggleRecord);
    this.btnMute.addEventListener('click', callbacks.onToggleMute);
  }

  public setMode(mode: GameMode): void {
    this.titleOverlay.classList.toggle('hidden', mode !== 'title');
    this.hudEl.classList.toggle('hidden', mode !== 'playing');
    this.dmvOverlay.classList.toggle('hidden', mode !== 'finished');
  }

  public setCameraLabel(mode: CameraMode): void {
    const label = mode === 'chase' ? 'CHASE' : mode === 'hood' ? 'HOOD' : 'ORBIT';
    this.btnCam.textContent = `CAM: ${label}`;
  }

  public setExhaustLabel(mode: ExhaustMode): void {
    this.btnExhaust.textContent =
      mode === 'ferrari' ? 'FERRARI V12' : mode === 'lambo' ? 'LAMBO V10' : "CIVIC '04";
  }

  public setRecordLabel(recording: boolean, secondsLeft?: number): void {
    this.btnRec.textContent = recording
      ? `● REC ${Math.ceil(secondsLeft ?? 0)}s`
      : 'REC 20s';
    this.btnRec.style.borderColor = recording ? '#ff4f6d' : '';
    this.btnRec.style.color = recording ? '#ff4f6d' : '';
  }

  public setMuteLabel(muted: boolean): void {
    this.btnMute.textContent = muted ? 'SFX: OFF' : 'SFX: ON';
  }

  public pushCombo(event: ComboEvent): void {
    const el = document.createElement('div');
    el.className = `combo-pop ${event.accent}`;
    el.textContent = `${event.title} +${event.points}`;
    this.comboFeed.appendChild(el);
    window.setTimeout(() => el.remove(), 1550);
  }

  public showBanner(text: string, durationMs = 2200): void {
    this.bannerToast.textContent = text;
    this.bannerToast.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.bannerToast.classList.add('hidden');
      this.toastTimer = null;
    }, durationMs);
  }

  public setHonkPromptVisible(visible: boolean): void {
    this.honkPromptEl.classList.toggle('hidden', !visible);
  }

  public setDispatchMessage(msg: string): void {
    this.dispatchTextEl.textContent = msg;
  }

  public update(
    stats: RunStats,
    mph: number,
    gear: number,
    rpm: number,
    isBoosting: boolean,
    isDrifting: boolean,
    isHonking: boolean,
    playerX: number,
    playerZ: number,
    playerHeading: number,
    activeCheckpoint: CheckpointDef | null,
    checkpointIdx: number,
    totalCheckpoints: number,
    avSnapshots: AVSnapshot[]
  ): void {
    // Permit timer
    const t = Math.max(0, stats.timeRemaining);
    const mins = Math.floor(t / 60);
    const secs = Math.floor(t % 60);
    const tenths = Math.floor((t * 10) % 10);
    this.timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
    this.timerEl.classList.toggle('urgent', t < 20);

    // Score & Combo Multiplier
    this.scoreEl.textContent = Math.round(stats.score).toLocaleString();
    this.multBadgeEl.textContent = `${stats.comboMultiplier}×`;
    this.multBadgeEl.classList.toggle('hot', stats.comboMultiplier >= 2);
    this.multFillEl.style.width = `${Math.round(stats.comboTimer * 100)}%`;

    // Waypoint compass
    if (activeCheckpoint) {
      this.cpStepEl.textContent = `DELIVERY ${checkpointIdx + 1} / ${totalCheckpoints}`;
      this.cpNameEl.textContent = activeCheckpoint.name;
      const dx = activeCheckpoint.x - playerX;
      const dz = activeCheckpoint.z - playerZ;
      const dist = Math.round(Math.hypot(dx, dz));
      this.cpDistEl.textContent = `${dist}m`;

      const targetAngle = Math.atan2(dx, dz);
      let rel = targetAngle - playerHeading;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      // Rotate upward arrow: positive rel is left, negative is right -> invert for CSS clockwise degrees
      this.compassArrowEl.style.transform = `rotate(${(-rel * 180) / Math.PI}deg)`;
    }

    // Politeness Violation Meter + SFMTA Drone Outrun Progress
    const viol = Math.min(100, Math.max(0, stats.politenessViolation));
    this.politenessFill.style.width = `${stats.droneActive ? Math.round(stats.droneOutrunProgress * 100) : viol}%`;
    this.politenessWrap.classList.toggle('drone-alert', stats.droneActive);
    const outrunLeft = Math.max(0, (1 - stats.droneOutrunProgress) * 8).toFixed(1);
    this.politenessStatus.textContent = stats.droneActive
      ? stats.droneLock >= 82
        ? 'BEAM LOCK! DRIFT/HONK!'
        : `OUTRUN DRONE: ${outrunLeft}s`
      : viol > 65
        ? 'RUDE HUMAN'
        : viol > 30
          ? 'FLAGGED'
          : 'TOLERATED';

    // Sourdough temp
    const temp = Math.round(Math.max(0, Math.min(100, stats.sourdoughTemp)));
    this.sourdoughPctEl.textContent = `${temp}%`;
    this.sourdoughFill.style.width = `${temp}%`;
    this.sourdoughStateEl.textContent =
      temp >= 80 ? 'PIPING HOT' : temp >= 50 ? 'WARM' : temp >= 25 ? 'LUKEWARM' : 'CRUSTY!';

    // Speedo & action pills
    this.speedEl.textContent = String(mph);
    this.gearEl.textContent = String(gear);
    this.rpmFill.style.width = `${Math.round(rpm * 100)}%`;
    this.pillBoost.classList.toggle('active', isBoosting);
    this.pillDrift.classList.toggle('active', isDrifting);
    this.pillHonk.classList.toggle('active', isHonking);

    // Mini-map
    this.drawMinimap(playerX, playerZ, playerHeading, activeCheckpoint, avSnapshots);
  }

  private drawMinimap(
    px: number,
    pz: number,
    heading: number,
    cp: CheckpointDef | null,
    avs: AVSnapshot[]
  ): void {
    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    ctx.clearRect(0, 0, size, size);

    // SF Bay backdrop
    ctx.fillStyle = '#0e2236';
    ctx.fillRect(0, 0, size, size);

    const toMap = (v: number) => ((v + WORLD_BOUND) / (WORLD_BOUND * 2)) * (size - 16) + 8;

    // Landmass square
    ctx.fillStyle = '#1b2638';
    ctx.fillRect(8, 8, size - 16, size - 16);

    // City road grid
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.24)';
    ctx.lineWidth = 2;
    for (const c of ROAD_COORDS) {
      const m = toMap(c);
      ctx.beginPath();
      ctx.moveTo(m, 8);
      ctx.lineTo(m, size - 8);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(8, m);
      ctx.lineTo(size - 8, m);
      ctx.stroke();
    }

    // AV fleet dots
    for (const av of avs) {
      ctx.fillStyle = av.panicked ? '#ff4f6d' : '#2cf6ff';
      const r = av.isBus ? 2.6 : 1.9;
      ctx.beginPath();
      ctx.arc(toMap(av.x), toMap(av.z), r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active checkpoint pulsing ring
    if (cp) {
      const cx = toMap(cp.x);
      const cz = toMap(cp.z);
      const pulse = 5 + Math.sin(performance.now() * 0.008) * 2.2;
      ctx.strokeStyle = '#7bff8d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cz, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#7bff8d';
      ctx.beginPath();
      ctx.arc(cx, cz, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player directional triangle
    const mx = toMap(px);
    const mz = toMap(pz);
    ctx.save();
    ctx.translate(mx, mz);
    // In world coords, heading=Math.PI is North (-Z -> up on minimap)
    ctx.rotate(Math.PI - heading);
    ctx.fillStyle = '#ffbe4f';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private formatClock(seconds: number): string {
    const t = Math.max(0, seconds);
    const mins = Math.floor(t / 60);
    const secs = Math.floor(t % 60);
    const tenths = Math.floor((t * 10) % 10);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  }

  public showDMVCard(stats: RunStats): void {
    let grade = 'C';
    let gradeLabel = 'CAUTIOUS BOOMER';
    let verdict = 'DMV Verdict: Mandatory Robo-Bus Orientation Scheduled.';

    if (!stats.won) {
      grade = 'F';
      gradeLabel = 'PERMIT EXPIRED';
      verdict = 'DMV Verdict: Keys Confiscated — Your Hatchback Is Now a Coffee Cart.';
    } else if (stats.score >= 5500) {
      grade = 'S';
      gradeLabel = 'MENACE TO AUTONOMY';
      verdict = 'DMV Verdict: Permit Revoked — See You on the Robo-Bus (Legendary Run!)';
    } else if (stats.score >= 3500) {
      grade = 'A';
      gradeLabel = 'CERTIFIED ROAD HAZARD';
      verdict = 'DMV Verdict: 14 Lidar Engineers Just Filed an Incident Postmortem.';
    } else if (stats.score >= 2000) {
      grade = 'B';
      gradeLabel = 'SOURDOUGH REBEL';
      verdict = 'DMV Verdict: Surprisingly Warm Bread, Unacceptably Human Steering.';
    }

    const citationNum = `CITATION #CA-2036-${String(Math.floor(1000 + (stats.score % 9000)))}`;
    this.lastCitationData = { grade, gradeLabel, verdict, citationNum, stats: { ...stats } };

    document.getElementById('citation-number')!.textContent = citationNum;
    document.getElementById('dmv-title')!.textContent = stats.won
      ? 'DELIVERY COMPLETE — OFFICIAL CITATION'
      : 'LEGACY PERMIT EXPIRED — OFFICIAL CITATION';
    document.getElementById('dmv-grade')!.textContent = grade;
    document.getElementById('dmv-grade-label')!.textContent = gradeLabel;
    document.getElementById('dmv-verdict')!.textContent = verdict;

    document.getElementById('stat-score')!.textContent = Math.round(stats.score).toLocaleString();
    document.getElementById('stat-time')!.textContent = this.formatClock(stats.elapsedRunSeconds);
    document.getElementById('stat-woken')!.textContent = String(stats.passengersWoken);
    document.getElementById('stat-airtime')!.textContent = `${stats.peakAirtimeSeconds.toFixed(1)}s`;
    document.getElementById('stat-threads')!.textContent = String(stats.cleanThreads);
    document.getElementById('stat-sourdough')!.textContent = `${Math.round(stats.sourdoughTemp)}%`;

    this.setMode('finished');
  }

  private downloadCitationPNG(): void {
    if (!this.lastCitationData) return;
    const { grade, gradeLabel, verdict, citationNum, stats } = this.lastCitationData;

    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 620;
    const ctx = canvas.getContext('2d')!;

    // Official California DMV parchment background
    ctx.fillStyle = '#f6eed7';
    ctx.fillRect(0, 0, 1000, 620);
    ctx.strokeStyle = '#1c2c47';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, 964, 584);

    // Header navy bar
    ctx.fillStyle = '#1c2c47';
    ctx.fillRect(36, 36, 928, 54);
    ctx.fillStyle = '#ffd76a';
    ctx.font = '800 20px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('STATE OF CALIFORNIA • DEPT. OF AUTONOMOUS MOBILITY', 56, 70);
    ctx.textAlign = 'right';
    ctx.fillText(citationNum, 944, 70);
    ctx.textAlign = 'left';

    // Title
    ctx.fillStyle = '#b92b27';
    ctx.font = '800 18px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('OFFICIAL LEGACY HUMAN DRIVING CITATION — SAN FRANCISCO 2036', 56, 130);
    ctx.fillStyle = '#152033';
    ctx.font = '800 40px system-ui, -apple-system, sans-serif';
    ctx.fillText('LAST HUMAN DRIVER', 56, 178);

    // Red Grade Stamp
    ctx.save();
    ctx.translate(870, 165);
    ctx.rotate(-0.08);
    ctx.fillStyle = '#b92b27';
    ctx.fillRect(-56, -56, 112, 112);
    ctx.strokeStyle = '#7d1815';
    ctx.lineWidth = 6;
    ctx.strokeRect(-56, -56, 112, 112);
    ctx.fillStyle = '#fffaf0';
    ctx.font = '800 68px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(grade, 0, 4);
    ctx.restore();

    // Grade label & verdict
    ctx.fillStyle = '#b92b27';
    ctx.font = '800 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(gradeLabel, 56, 232);
    ctx.fillStyle = '#263448';
    ctx.font = '600 21px system-ui, -apple-system, sans-serif';
    ctx.fillText(verdict, 56, 266, 760);

    // Stats grid
    const entries: [string, string][] = [
      ['TOTAL SCORE', Math.round(stats.score).toLocaleString()],
      ['RUN TIME', this.formatClock(stats.elapsedRunSeconds)],
      ['PASSENGERS WOKEN', String(stats.passengersWoken)],
      ['PEAK AIRTIME', `${stats.peakAirtimeSeconds.toFixed(1)}s`],
      ['CLEAN THREADS', String(stats.cleanThreads)],
      ['SOURDOUGH FRESHNESS', `${Math.round(stats.sourdoughTemp)}%`],
    ];

    entries.forEach(([k, v], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = 56 + col * 452;
      const by = 304 + row * 86;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx, by, 432, 72);
      ctx.strokeStyle = 'rgba(24, 33, 48, 0.2)';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, 432, 72);

      ctx.fillStyle = '#516178';
      ctx.font = '700 15px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText(k, bx + 18, by + 26);

      ctx.fillStyle = '#152033';
      ctx.font = '800 28px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText(v, bx + 18, by + 57);
    });

    // Footer plate stamp
    ctx.fillStyle = '#516178';
    ctx.font = '700 15px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('VEHICLE: 2004 TEAL HATCHBACK • PLATE: HMN 04 • BUMPER: "MY OTHER CAR IS A HORSE"', 56, 582);

    const link = document.createElement('a');
    link.download = 'last-human-driver-citation.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  }
}
