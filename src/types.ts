export type GameMode = 'title' | 'playing' | 'finished';

export type CameraMode = 'chase' | 'hood' | 'orbit';

export type ExhaustMode = 'civic' | 'ferrari' | 'lambo';

export interface CheckpointDef {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  radius: number;
  bonusTime: number;
  color: number;
}

export interface RunStats {
  score: number;
  passengersWoken: number;
  airtimeSeconds: number;
  peakAirtimeSeconds: number;
  elapsedRunSeconds: number;
  cleanThreads: number;
  waymoJumps: number;
  maxHonkChain: number;
  driftScore: number;
  sourdoughTemp: number; // 0..100
  politenessViolation: number; // 0..100
  checkpointsCompleted: number;
  timeRemaining: number;
  won: boolean;
  droneActive: boolean;
  droneLock: number; // 0..100 remote override beam lock
  droneOutrunProgress: number; // 0..1 outrun progress for +1,000 UNGOVERNABLE
  comboMultiplier: number; // 1..5
  comboTimer: number; // 0..1 normalized decay
}

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  boost: boolean;
  honk: boolean;
  honkJustPressed: boolean;
}

export interface ComboEvent {
  title: string;
  points: number;
  accent: 'gold' | 'cyan' | 'coral' | 'lime';
}

export interface AVSnapshot {
  x: number;
  z: number;
  panicked: boolean;
  isBus: boolean;
}
