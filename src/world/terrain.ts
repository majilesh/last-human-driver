import * as THREE from 'three';
import type { CheckpointDef } from '../types';

export const BLOCK_STEP = 64;
export const ROAD_COORDS = [-192, -128, -64, 0, 64, 128, 192] as const;
export const ROAD_WIDTH = 18;
export const ROAD_HALF = ROAD_WIDTH / 2;
export const SIDEWALK_OUTER = ROAD_HALF + 4.2; // 13.2 from road center
export const WORLD_BOUND = 212;
export const WATER_LEVEL = -1.6;

export interface BlockBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  isPlaza: boolean;
  isLandmark?: 'ferry' | 'lombard' | 'yc';
}

export const CHECKPOINTS: CheckpointDef[] = [
  {
    id: 'ferry',
    name: 'FERRY BUILDING',
    subtitle: 'Embarcadero Waterfront',
    x: 192,
    z: -64,
    radius: 14,
    bonusTime: 25,
    color: 0xffbe4f,
  },
  {
    id: 'lombard',
    name: 'LOMBARD HILL CREST',
    subtitle: 'Crookedest Sourdough Drop',
    x: -64,
    z: -64,
    radius: 14,
    bonusTime: 30,
    color: 0x2cf6ff,
  },
  {
    id: 'yc',
    name: 'DOGPATCH YC WAREHOUSE',
    subtitle: 'Final Delivery — Demo Day!',
    x: 128,
    z: 192,
    radius: 15,
    bonusTime: 0,
    color: 0xff6622,
  },
];

// Smooth analytical SF hills: steep crests for genuine airtime, flat waterfront
function gauss(x: number, z: number, cx: number, cz: number, amp: number, sx: number, sz: number): number {
  const dx = (x - cx) / sx;
  const dz = (z - cz) / sz;
  return amp * Math.exp(-(dx * dx + dz * dz));
}

export function getTerrainHeight(x: number, z: number): number {
  let h = 0.8;
  // Lombard / Nob Hill — tallest dramatic crest!
  h += gauss(x, z, -64, -64, 21.5, 58, 54);
  // Russian Hill / Twin Peaks west ridge
  h += gauss(x, z, -128, 64, 17.0, 56, 60);
  // Telegraph Hill north-east rise
  h += gauss(x, z, 64, -128, 12.5, 48, 46);
  // Potrero Hill south-central rise
  h += gauss(x, z, 0, 128, 11.5, 54, 48);
  // Dramatic steep crest right ahead of spawn at (0, 22) -> guaranteed Bullitt airtime in first 5 seconds!
  h += gauss(x, z, 0, 22, 8.8, 22, 16);
  // Secondary undulating crest at (0, -28)
  h += gauss(x, z, 0, -28, 6.5, 30, 26);
  // Pacific Heights northwest shoulder
  h += gauss(x, z, -160, -140, 14.0, 54, 54);

  // Smoothly flatten Embarcadero waterfront (+X) and Dogpatch industrial edge (+X, +Z)
  if (x > 152) {
    const t = Math.min(1, (x - 152) / 48);
    const smooth = t * t * (3 - 2 * t);
    h = h * (1 - smooth) + 0.85 * smooth;
  }
  if (x > 85 && z > 150) {
    const tx = Math.min(1, (x - 85) / 50);
    const tz = Math.min(1, (z - 150) / 42);
    const smooth = tx * tz;
    h = h * (1 - smooth * 0.85) + 1.0 * (smooth * 0.85);
  }
  return h;
}

const _nTmp = new THREE.Vector3();
export function getTerrainNormal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.8;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  _nTmp.set(hL - hR, 2 * eps, hD - hU).normalize();
  return target.copy(_nTmp);
}

export function isOnRoad(x: number, z: number, margin = 0): boolean {
  const half = ROAD_HALF + margin;
  for (let i = 0; i < ROAD_COORDS.length; i++) {
    const c = ROAD_COORDS[i];
    if (Math.abs(x - c) <= half || Math.abs(z - c) <= half) {
      return true;
    }
  }
  return false;
}

export function generateCityBlocks(): BlockBox[] {
  const blocks: BlockBox[] = [];
  for (let ix = 0; ix < ROAD_COORDS.length - 1; ix++) {
    for (let iz = 0; iz < ROAD_COORDS.length - 1; iz++) {
      const rMinX = ROAD_COORDS[ix];
      const rMaxX = ROAD_COORDS[ix + 1];
      const rMinZ = ROAD_COORDS[iz];
      const rMaxZ = ROAD_COORDS[iz + 1];

      const minX = rMinX + SIDEWALK_OUTER;
      const maxX = rMaxX - SIDEWALK_OUTER;
      const minZ = rMinZ + SIDEWALK_OUTER;
      const maxZ = rMaxZ - SIDEWALK_OUTER;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;

      // Pedestrian plazas at a couple of central blocks for open sightlines & bollards
      const isPlaza =
        (ix === 3 && iz === 3) || // Central SF civic plaza near spawn
        (ix === 2 && iz === 1); // Lombard floral park corner

      let isLandmark: BlockBox['isLandmark'];
      if (ix === 5 && iz === 1) isLandmark = 'ferry';
      else if (ix === 1 && iz === 1) isLandmark = 'lombard';
      else if (ix === 4 && iz === 5) isLandmark = 'yc';

      blocks.push({ minX, maxX, minZ, maxZ, cx, cz, isPlaza, isLandmark });
    }
  }
  return blocks;
}

export const CITY_BLOCKS: BlockBox[] = generateCityBlocks();

export interface JumpRampDef {
  x: number;
  z: number;
  dirX: number; // Launch direction unit vector
  dirZ: number;
  width: number;
  length: number;
  launchVy: number;
}

// Iconic SF wooden construction jump ramps placed for massive Bullitt / Crazy Taxi airtime!
export const JUMP_RAMPS: JumpRampDef[] = [
  // Dramatic crest jump right ahead of spawn -> guaranteed air in first 5 seconds over crossing AVs!
  { x: 0, z: 20, dirX: 0, dirZ: -1, width: 7.2, length: 9.5, launchVy: 15.2 },
  // Heading East toward Ferry Building on -64 street
  { x: 112, z: -64, dirX: 1, dirZ: 0, width: 6.5, length: 9.5, launchVy: 14.5 },
  // Steep Lombard Hill crest launcher (approaching from East)
  { x: -24, z: -64, dirX: -1, dirZ: 0, width: 6.5, length: 9.5, launchVy: 15.5 },
  // Embarcadero high-speed jump heading South toward Dogpatch YC!
  { x: 192, z: 32, dirX: 0, dirZ: 1, width: 6.5, length: 9.5, launchVy: 14.5 },
  // Dogpatch final straightaway stunt jump!
  { x: 128, z: 144, dirX: 0, dirZ: 1, width: 6.5, length: 9.5, launchVy: 15.0 },
];

