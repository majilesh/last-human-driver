import type { ExhaustMode } from '../types';

function makeSoftClipCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * amount);
  }
  return curve;
}

export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;

  // 4-oscillator multi-mode Exhaust Synthesizer bank
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private osc3: OscillatorNode | null = null;
  private osc4: OscillatorNode | null = null;
  private g1: GainNode | null = null;
  private g2: GainNode | null = null;
  private g3: GainNode | null = null;
  private g4: GainNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private screechGain: GainNode | null = null;
  private avHumGain: GainNode | null = null;
  private hornGain: GainNode | null = null;
  private hornActive = false;

  private exhaustMode: ExhaustMode = 'civic';
  private lastGear = 1;
  private shiftBlipTimer = 0; // 70ms RPM drop + rev-match blip on Ferrari/Lambo shifts
  private overrunCooldown = 0;

  private muted = false;
  private started = false;
  private musicTimer = 0;
  private musicStep = 0;
  private intenseMode = false;

  // Sunny SF lo-fi synth-funk progression (Fmaj7 - Em7 - Dm7 - Cmaj7)
  private readonly bassNotes = [
    87.31, 0, 87.31, 110.0, 98.0, 0, 82.41, 0,
    73.42, 0, 73.42, 87.31, 65.41, 0, 98.0, 73.42,
  ];
  private readonly chordRoots = [174.61, 164.81, 146.83, 130.81];

  public init(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
    } catch {
      return;
    }

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.42;
    this.masterGain.connect(this.ctx.destination);
    this.recordDest = this.ctx.createMediaStreamDestination();
    this.masterGain.connect(this.recordDest);

    // Reusable white noise buffer for tire screech & Lambo overrun exhaust pops
    this.noiseBuffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 1.5, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // 1. 4-Oscillator Exhaust Synthesizer -> WaveShaperNode saturator -> Resonant BiquadFilterNode
    this.shaper = this.ctx.createWaveShaper();
    this.shaper.curve = makeSoftClipCurve(1.4);
    this.shaper.oversample = '2x';

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 320;
    this.engineFilter.Q.value = 3.0;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.osc1 = this.ctx.createOscillator();
    this.osc2 = this.ctx.createOscillator();
    this.osc3 = this.ctx.createOscillator();
    this.osc4 = this.ctx.createOscillator();

    this.g1 = this.ctx.createGain();
    this.g2 = this.ctx.createGain();
    this.g3 = this.ctx.createGain();
    this.g4 = this.ctx.createGain();

    this.osc1.connect(this.g1);
    this.osc2.connect(this.g2);
    this.osc3.connect(this.g3);
    this.osc4.connect(this.g4);

    this.g1.connect(this.shaper);
    this.g2.connect(this.shaper);
    this.g3.connect(this.shaper);
    this.g4.connect(this.shaper);

    this.shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.osc1.start();
    this.osc2.start();
    this.osc3.start();
    this.osc4.start();

    this.applyExhaustModeNodes();

    // 2. Tire Screech (filtered white noise)
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = this.noiseBuffer;
    noiseSrc.loop = true;

    const screechFilter = this.ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1450;
    screechFilter.Q.value = 7.5;

    this.screechGain = this.ctx.createGain();
    this.screechGain.gain.value = 0;
    noiseSrc.connect(screechFilter);
    screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.masterGain);
    noiseSrc.start();

    // 3. Soft Futuristic AV Sci-Fi Hum
    const avOsc1 = this.ctx.createOscillator();
    const avOsc2 = this.ctx.createOscillator();
    avOsc1.type = 'sine';
    avOsc2.type = 'sine';
    avOsc1.frequency.value = 220;
    avOsc2.frequency.value = 330.8;
    this.avHumGain = this.ctx.createGain();
    this.avHumGain.gain.value = 0;
    avOsc1.connect(this.avHumGain);
    avOsc2.connect(this.avHumGain);
    this.avHumGain.connect(this.masterGain);
    avOsc1.start();
    avOsc2.start();

    // 4. Obnoxious 2004 Dual-Tone Car Horn (415 Hz + 518 Hz)
    const hornFilter = this.ctx.createBiquadFilter();
    hornFilter.type = 'bandpass';
    hornFilter.frequency.value = 920;
    hornFilter.Q.value = 1.6;

    this.hornGain = this.ctx.createGain();
    this.hornGain.gain.value = 0;

    const h1 = this.ctx.createOscillator();
    const h2 = this.ctx.createOscillator();
    h1.type = 'sawtooth';
    h2.type = 'square';
    h1.frequency.value = 415;
    h2.frequency.value = 518;
    h1.connect(hornFilter);
    h2.connect(hornFilter);
    hornFilter.connect(this.hornGain);
    this.hornGain.connect(this.masterGain);
    h1.start();
    h2.start();

    this.started = true;
  }

  public getAudioStream(): MediaStream | null {
    return this.recordDest ? this.recordDest.stream : null;
  }

  public getExhaustMode(): ExhaustMode {
    return this.exhaustMode;
  }

  public cycleExhaustMode(): ExhaustMode {
    const order: ExhaustMode[] = ['civic', 'ferrari', 'lambo'];
    this.exhaustMode = order[(order.indexOf(this.exhaustMode) + 1) % order.length];
    this.applyExhaustModeNodes();
    return this.exhaustMode;
  }

  private applyExhaustModeNodes(): void {
    if (!this.ctx || !this.osc1 || !this.osc2 || !this.osc3 || !this.osc4) return;
    if (!this.g1 || !this.g2 || !this.g3 || !this.g4 || !this.shaper || !this.engineFilter) return;

    const now = this.ctx.currentTime;
    if (this.exhaustMode === 'civic') {
      this.osc1.type = 'sawtooth';
      this.osc2.type = 'triangle';
      this.osc3.type = 'sine';
      this.osc4.type = 'sine';
      this.g1.gain.setTargetAtTime(0.65, now, 0.03);
      this.g2.gain.setTargetAtTime(0.45, now, 0.03);
      this.g3.gain.setTargetAtTime(0.0, now, 0.03);
      this.g4.gain.setTargetAtTime(0.0, now, 0.03);
      this.shaper.curve = makeSoftClipCurve(1.3);
      this.engineFilter.type = 'lowpass';
      this.engineFilter.Q.setTargetAtTime(3.2, now, 0.04);
    } else if (this.exhaustMode === 'ferrari') {
      // Flat-plane 9,000 RPM Italian V12: 1x, 1.5x, 2x, 3x harmonics + soft-clip + peaking metallic howl!
      this.osc1.type = 'sawtooth';
      this.osc2.type = 'sawtooth';
      this.osc3.type = 'triangle';
      this.osc4.type = 'sawtooth';
      this.g1.gain.setTargetAtTime(0.42, now, 0.03);
      this.g2.gain.setTargetAtTime(0.36, now, 0.03);
      this.g3.gain.setTargetAtTime(0.28, now, 0.03);
      this.g4.gain.setTargetAtTime(0.22, now, 0.03);
      this.shaper.curve = makeSoftClipCurve(3.4);
      this.engineFilter.type = 'peaking';
      this.engineFilter.gain.setTargetAtTime(8.5, now, 0.04);
      this.engineFilter.Q.setTargetAtTime(3.6, now, 0.04);
    } else {
      // Deep odd-firing Lambo V10: 0.5x triangle sub-growl + 1x, 1.25x, 2.5x sawtooths + warm overdrive!
      this.osc1.type = 'triangle';
      this.osc2.type = 'sawtooth';
      this.osc3.type = 'sawtooth';
      this.osc4.type = 'sawtooth';
      this.g1.gain.setTargetAtTime(0.62, now, 0.03);
      this.g2.gain.setTargetAtTime(0.44, now, 0.03);
      this.g3.gain.setTargetAtTime(0.32, now, 0.03);
      this.g4.gain.setTargetAtTime(0.22, now, 0.03);
      this.shaper.curve = makeSoftClipCurve(4.2);
      this.engineFilter.type = 'lowpass';
      this.engineFilter.Q.setTargetAtTime(4.8, now, 0.04);
    }
  }

  /**
   * Authentic Lambo V10 overrun exhaust crackle pops & burbles:
   * 3–6 randomized 20–40ms bandpass noise + low-sine thump bursts over 0.7s.
   */
  public triggerOverrunPops(onPop?: () => void): void {
    if (this.exhaustMode !== 'lambo' || this.overrunCooldown > 0) return;
    this.overrunCooldown = 0.65;

    const count = 3 + Math.floor(Math.random() * 4); // 3 to 6 pops
    for (let i = 0; i < count; i++) {
      const delaySec = 0.04 + (i / count) * 0.55 + Math.random() * 0.11;
      const durSec = 0.02 + Math.random() * 0.02; // 20–40ms burst

      if (onPop) {
        window.setTimeout(onPop, Math.round(delaySec * 1000));
      }

      if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) continue;
      const t = this.ctx.currentTime + delaySec;

      // Crisp bandpass crackle noise burst
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(850 + Math.random() * 900, t);
      bp.Q.setValueAtTime(2.4, t);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.26, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + durSec);
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(t);
      noise.stop(t + durSec + 0.01);

      // Low-sine exhaust thump
      const thump = this.ctx.createOscillator();
      const tGain = this.ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(115 + Math.random() * 35, t);
      thump.frequency.exponentialRampToValueAtTime(42, t + durSec + 0.02);
      tGain.gain.setValueAtTime(0.24, t);
      tGain.gain.exponentialRampToValueAtTime(0.001, t + durSec + 0.025);
      thump.connect(tGain);
      tGain.connect(this.masterGain);
      thump.start(t);
      thump.stop(t + durSec + 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  public setIntense(intense: boolean): void {
    this.intenseMode = intense;
  }

  public updateContinuous(
    dt: number,
    rpm: number,
    gear: number,
    throttleOn: boolean,
    boosting: boolean,
    drifting: boolean,
    honking: boolean,
    closestAVDist: number,
    isPlaying: boolean
  ): void {
    if (this.overrunCooldown > 0) this.overrunCooldown = Math.max(0, this.overrunCooldown - dt);
    if (this.shiftBlipTimer > 0) this.shiftBlipTimer = Math.max(0, this.shiftBlipTimer - dt);

    // Detect automatic gear shifts -> trigger crisp 70ms RPM drop + rev-match blip!
    if (isPlaying && gear !== this.lastGear) {
      if (this.exhaustMode === 'ferrari' || this.exhaustMode === 'lambo') {
        this.shiftBlipTimer = 0.07; // 70ms crisp shift transient!
      }
      this.lastGear = gear;
    }

    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (
      this.osc1 &&
      this.osc2 &&
      this.osc3 &&
      this.osc4 &&
      this.engineFilter &&
      this.engineGain
    ) {
      // Apply 70ms gear-shift RPM dip & rev-match blip
      const shiftMod =
        this.shiftBlipTimer > 0.035
          ? -0.22 // Quick RPM drop on clutch-out
          : this.shiftBlipTimer > 0
            ? 0.14 // Crisp rev-match blip
            : 0;
      const effRpm = Math.max(0.1, Math.min(1.08, rpm + shiftMod));

      if (this.exhaustMode === 'civic') {
        const sputter = Math.sin(now * (boosting ? 62 : 24)) * (boosting ? 9 : 3.5);
        const baseFreq = 46 + effRpm * 125 + (boosting ? 32 : 0) + sputter;
        this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.035);
        this.osc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.035);
        this.engineFilter.frequency.setTargetAtTime(
          220 + effRpm * 680 + (boosting ? 450 : 0),
          now,
          0.05
        );
        const targetVol = isPlaying ? 0.14 + effRpm * 0.14 + (boosting ? 0.08 : 0) : 0.04;
        this.engineGain.gain.setTargetAtTime(targetVol, now, 0.05);
      } else if (this.exhaustMode === 'ferrari') {
        // High-revving 9,000 RPM Ferrari V12: fundamental sweeps cleanly up to ~780 Hz at redline!
        const fundamental = 105 + effRpm * 620 + (boosting ? 55 : 0);
        this.osc1.frequency.setTargetAtTime(fundamental * 1.0, now, 0.022);
        this.osc2.frequency.setTargetAtTime(fundamental * 1.5, now, 0.022);
        this.osc3.frequency.setTargetAtTime(fundamental * 2.0, now, 0.022);
        this.osc4.frequency.setTargetAtTime(fundamental * 3.0, now, 0.022);
        // Throttle-reactive metallic peaking filter: 1.1 kHz – 2.6 kHz
        const peakFreq = 1100 + effRpm * 1250 + (throttleOn || boosting ? 250 : 0);
        this.engineFilter.frequency.setTargetAtTime(peakFreq, now, 0.03);
        const targetVol = isPlaying
          ? (throttleOn || boosting ? 0.13 : 0.075) + effRpm * 0.11
          : 0.035;
        this.engineGain.gain.setTargetAtTime(targetVol, now, 0.04);
      } else {
        // Deep odd-firing Lambo V10: 0.5x sub-growl + 1x, 1.25x, 2.5x sawtooths
        const fundamental = 72 + effRpm * 340 + (boosting ? 45 : 0);
        this.osc1.frequency.setTargetAtTime(fundamental * 0.5, now, 0.028);
        this.osc2.frequency.setTargetAtTime(fundamental * 1.0, now, 0.028);
        this.osc3.frequency.setTargetAtTime(fundamental * 1.25, now, 0.028);
        this.osc4.frequency.setTargetAtTime(fundamental * 2.5, now, 0.028);
        // Punchy mid-low resonant filter: 500–1400 Hz
        const cutFreq = 500 + effRpm * 760 + (throttleOn || boosting ? 140 : 0);
        this.engineFilter.frequency.setTargetAtTime(cutFreq, now, 0.035);
        const targetVol = isPlaying
          ? (throttleOn || boosting ? 0.15 : 0.09) + effRpm * 0.12
          : 0.04;
        this.engineGain.gain.setTargetAtTime(targetVol, now, 0.04);
      }
    }

    // Tire screech
    if (this.screechGain) {
      this.screechGain.gain.setTargetAtTime(isPlaying && drifting ? 0.14 : 0, now, 0.05);
    }

    // Nearby AV futuristic hum
    if (this.avHumGain) {
      const prox = Math.max(0, 1 - closestAVDist / 24);
      this.avHumGain.gain.setTargetAtTime(prox * prox * 0.085, now, 0.08);
    }

    // Dual-tone 2004 horn
    if (this.hornGain && honking !== this.hornActive) {
      this.hornActive = honking;
      this.hornGain.gain.setTargetAtTime(honking ? 0.24 : 0, now, 0.015);
    }

    // Upbeat procedural sunny lo-fi synth-funk groove
    if (isPlaying && !this.muted) {
      const stepDur = this.intenseMode ? 0.132 : 0.155;
      this.musicTimer += dt;
      if (this.musicTimer >= stepDur) {
        this.musicTimer -= stepDur;
        this.triggerMusicStep(this.musicStep);
        this.musicStep = (this.musicStep + 1) % 16;
      }
    }
  }

  private triggerMusicStep(step: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const bassFreq = this.bassNotes[step];
    if (bassFreq > 0) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filt = this.ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(bassFreq, now);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(520, now);
      filt.frequency.exponentialRampToValueAtTime(160, now + 0.14);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(filt);
      filt.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.16);
    }

    if (step % 4 === 0) {
      const root = this.chordRoots[Math.floor(step / 4) % this.chordRoots.length];
      const ratios = [1, 1.25, 1.5, 1.875];
      for (const r of ratios) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(root * r, now);
        gain.gain.setValueAtTime(0.028, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.44);
      }
    }

    if (step === 0 || step === 8 || (this.intenseMode && (step === 6 || step === 14))) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(130, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.1);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.13);
    }

    if (step % 2 === 1 || this.intenseMode) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(6400 + (step % 3) * 900, now);
      gain.gain.setValueAtTime(step % 4 === 2 ? 0.022 : 0.011, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.035);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.04);
    }
  }

  public playAVChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [1174.66, 880.0];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);
      gain.gain.setValueAtTime(0.11, now + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.085 + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.2);
    });
  }

  public playLandingThud(intensity: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.18);
    gain.gain.setValueAtTime(0.28 * Math.min(1, intensity), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playCheckpointFanfare(isFinal: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = isFinal
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }
}
