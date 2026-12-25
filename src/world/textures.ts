import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/**
 * High-contrast stylized SF asphalt road texture:
 * - Outer Legacy Human Shoulder (weathered amber line)
 * - Inner AV-Only Express Lanes (glowing cyan lane borders + cyan chevrons)
 * - Center cable-car steel slot tracks
 */
export function createRoadTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);

  // Warm charcoal asphalt base
  ctx.fillStyle = '#2c313c';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle asphalt grain
  for (let i = 0; i < 4200; i++) {
    const x = (i * 73) % 512;
    const y = ((i * 197) + Math.floor(i / 7) * 31) % 512;
    const shade = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, 2, 2);
  }

  // Legacy Human Shoulders (left & right outer edges)
  ctx.fillStyle = '#363b47';
  ctx.fillRect(0, 0, 62, 512);
  ctx.fillRect(450, 0, 62, 512);

  // Weathered amber shoulder lines
  ctx.fillStyle = '#e5a94c';
  ctx.fillRect(60, 0, 6, 512);
  ctx.fillRect(446, 0, 6, 512);

  // Glowing cyan AV-Only Express Lane strips
  ctx.fillStyle = 'rgba(44, 246, 255, 0.10)';
  ctx.fillRect(74, 0, 152, 512);
  ctx.fillRect(286, 0, 152, 512);

  // Dashed cyan lane borders
  ctx.fillStyle = '#2cf6ff';
  for (let y = 0; y < 512; y += 64) {
    ctx.fillRect(72, y + 8, 5, 34);
    ctx.fillRect(435, y + 8, 5, 34);
  }

  // Cyan directional chevrons in AV Express Lanes
  ctx.strokeStyle = 'rgba(44, 246, 255, 0.62)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let y = 44; y < 512; y += 128) {
    // Left lane (pointing down / +Z)
    ctx.beginPath();
    ctx.moveTo(122, y - 18);
    ctx.lineTo(150, y + 10);
    ctx.lineTo(178, y - 18);
    ctx.stroke();

    // Right lane (pointing up / -Z)
    ctx.beginPath();
    ctx.moveTo(334, y + 18);
    ctx.lineTo(362, y - 10);
    ctx.lineTo(390, y + 18);
    ctx.stroke();
  }

  // Center double-yellow divider + SF cable-car steel tracks!
  ctx.fillStyle = '#f2b84b';
  ctx.fillRect(250, 0, 4, 512);
  ctx.fillRect(258, 0, 4, 512);

  // Steel cable car rails
  ctx.fillStyle = '#8b97a8';
  ctx.fillRect(228, 0, 4, 512);
  ctx.fillRect(280, 0, 4, 512);
  ctx.fillStyle = '#14171f';
  ctx.fillRect(255, 0, 2, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Intersection plaza texture with glowing cyan AV reservation grid & crosswalks
 */
export function createIntersectionTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);

  ctx.fillStyle = '#2a2f3a';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle cyan AV reservation matrix in center
  ctx.strokeStyle = 'rgba(44, 246, 255, 0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(108, 108, 296, 296);

  ctx.strokeStyle = 'rgba(44, 246, 255, 0.16)';
  ctx.lineWidth = 2;
  for (let i = 156; i <= 356; i += 50) {
    ctx.beginPath();
    ctx.moveTo(i, 108);
    ctx.lineTo(i, 404);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(108, i);
    ctx.lineTo(404, i);
    ctx.stroke();
  }

  // Glowing center hub diamond
  ctx.strokeStyle = 'rgba(44, 246, 255, 0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(256, 200);
  ctx.lineTo(312, 256);
  ctx.lineTo(256, 312);
  ctx.lineTo(200, 256);
  ctx.closePath();
  ctx.stroke();

  // Crosswalk stripes on all 4 sides
  ctx.fillStyle = 'rgba(245, 242, 234, 0.72)';
  for (let i = 90; i < 420; i += 34) {
    ctx.fillRect(i, 22, 18, 52);
    ctx.fillRect(i, 438, 18, 52);
    ctx.fillRect(22, i, 52, 18);
    ctx.fillRect(438, i, 52, 18);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Stylized SF Victorian rowhouse facade with bay windows & warm sunset reflections
 */
export function createVictorianFacadeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);

  // Neutral cream-white base so InstancedMesh instanceColor tints it into pastel palettes!
  ctx.fillStyle = '#f2ede4';
  ctx.fillRect(0, 0, 256, 512);

  // Horizontal wood clapboard siding lines
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 0; y < 512; y += 16) {
    ctx.fillRect(0, y, 256, 2);
  }

  // Ornate top cornice & trim
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 26);
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(0, 26, 256, 6);

  // 3 floors of SF bay windows
  for (let row = 0; row < 3; row++) {
    const wy = 56 + row * 124;
    // White Victorian window trim frame
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(26, wy - 8, 204, 92);

    // 3 panes per bay
    for (let col = 0; col < 3; col++) {
      const wx = 38 + col * 64;
      // Golden-hour glass gradient
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + 74);
      grad.addColorStop(0, '#3a5374');
      grad.addColorStop(0.55, '#6c8aa6');
      grad.addColorStop(1, '#f0b67d');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, 52, 74);

      // Mullion crossbars
      ctx.fillStyle = '#fffdf8';
      ctx.fillRect(wx, wy + 34, 52, 4);
      ctx.fillRect(wx + 24, wy, 4, 74);
    }

    // Decorative sill
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(22, wy + 84, 212, 6);
  }

  // Ground floor entryway
  ctx.fillStyle = '#d9d0c1';
  ctx.fillRect(0, 428, 256, 84);
  ctx.fillStyle = '#5c3c2e';
  ctx.fillRect(96, 442, 64, 70);
  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(92, 436, 72, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Rear bumper sticker for the player's 2004 hatchback: "MY OTHER CAR IS A HORSE"
 */
export function createBumperStickerTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#f8f1d4';
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#171c26';
  ctx.font = 'bold 34px "Space Grotesk", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MY OTHER CAR IS A HORSE', 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * License plate texture: "2004 HMN"
 */
export function createLicensePlateTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#f4f6f9';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1b4079';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 116);

  ctx.fillStyle = '#c83e3b';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('California', 128, 34);

  ctx.fillStyle = '#1b4079';
  ctx.font = 'bold 50px "JetBrains Mono", monospace';
  ctx.fillText('HMN 04', 128, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Crisp rooftop LED ticker texture for AV Pods & Robo-Buses.
 * Cached by message key so there is zero per-frame canvas overhead!
 */
export type LEDStyle = 'cruise' | 'warn' | 'panic';

const ledCache = new Map<string, THREE.CanvasTexture>();

export function getAVLedTexture(text: string, style: LEDStyle): THREE.CanvasTexture {
  const key = `${style}::${text}`;
  const existing = ledCache.get(key);
  if (existing) return existing;

  // 2x high-resolution crisp rounded-pill LED banner for effortless readability at 1280x720
  const [canvas, ctx] = makeCanvas(1024, 192);
  ctx.clearRect(0, 0, 1024, 192);

  const accent = style === 'panic' ? '#ff3b5c' : style === 'warn' ? '#ffbe3d' : '#2cf6ff';
  const bg = style === 'panic' ? 'rgba(28, 6, 14, 0.94)' : style === 'warn' ? 'rgba(32, 20, 4, 0.94)' : 'rgba(7, 22, 34, 0.92)';

  // Rounded pill backdrop
  const r = 42;
  const x = 14;
  const y = 14;
  const w = 996;
  const h = 164;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = bg;
  ctx.fill();

  // Subtle LED matrix scanlines clipped inside pill
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let sy = y; sy < y + h; sy += 8) {
    ctx.fillRect(x, sy, w, 2);
  }
  ctx.restore();

  // Bright high-contrast border
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 18;
  ctx.stroke();

  // Bold crisp monospace text
  ctx.fillStyle = style === 'panic' ? '#fff3f5' : '#ffffff';
  ctx.shadowColor = accent;
  ctx.shadowBlur = 14;
  ctx.font = '800 58px ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 98, 920);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  ledCache.set(key, tex);
  return tex;
}

/**
 * Floating "! ☕" woken-passenger alert sprite texture
 */
let wokeIconTex: THREE.CanvasTexture | null = null;
export function getWokeAlertTexture(): THREE.CanvasTexture {
  if (wokeIconTex) return wokeIconTex;
  const [canvas, ctx] = makeCanvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);

  ctx.beginPath();
  ctx.roundRect(12, 12, 232, 104, 36);
  ctx.fillStyle = 'rgba(26, 12, 18, 0.92)';
  ctx.fill();
  ctx.strokeStyle = '#ffbe3d';
  ctx.lineWidth = 8;
  ctx.stroke();

  // Crisp bold "!" + stylized coffee cup icon
  ctx.fillStyle = '#ff3b5c';
  ctx.font = '900 72px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 74, 68);

  // Stylized steaming coffee mug
  ctx.fillStyle = '#fff5e4';
  ctx.beginPath();
  ctx.roundRect(126, 46, 54, 48, 8);
  ctx.fill();
  ctx.strokeStyle = '#fff5e4';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(182, 68, 13, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  // Coffee splash lines
  ctx.strokeStyle = '#ffbe3d';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(140, 38);
  ctx.lineTo(136, 24);
  ctx.moveTo(156, 36);
  ctx.lineTo(160, 22);
  ctx.stroke();

  wokeIconTex = new THREE.CanvasTexture(canvas);
  wokeIconTex.colorSpace = THREE.SRGBColorSpace;
  return wokeIconTex;
}

/**
 * YC Dogpatch Warehouse signage texture ("Y COMBINATOR — DOGPATCH")
 */
export function createYCSignTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#ff6600';
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = '#fffaf0';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 484, 228);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 124px "Space Grotesk", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Y', 120, 130);

  ctx.textAlign = 'left';
  ctx.font = 'bold 42px "Space Grotesk", Arial, sans-serif';
  ctx.fillText('DOGPATCH', 200, 102);
  ctx.font = 'bold 30px "JetBrains Mono", monospace';
  ctx.fillText('WAREHOUSE', 200, 154);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
