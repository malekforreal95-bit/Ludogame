import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Modular 3D Dice Skin Builders.
 * Each builder constructs a reusable composite THREE.Group (body + optional 3D accent trims)
 * centered strictly at (0, 0, 0) with identical outer bounding envelope (~1.18 cube)
 * and standard opposite-face casino numbering:
 *   0: +X (right)  -> 2
 *   1: -X (left)   -> 5
 *   2: +Y (top)    -> 3
 *   3: -Y (bottom) -> 4
 *   4: +Z (front)  -> 1
 *   5: -Z (back)   -> 6
 */
export const FACE_VALUES_ORDER = [2, 5, 3, 4, 1, 6] as const;

export interface BuiltDiceSkinAsset {
  group: THREE.Group;
  dispose: () => void;
}

const PIP_COORDS: Record<number, Array<[number, number]>> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.27, 0.27],
    [0.5, 0.5],
    [0.73, 0.73],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.5, 0.5],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  6: [
    [0.27, 0.22],
    [0.73, 0.22],
    [0.27, 0.5],
    [0.73, 0.5],
    [0.27, 0.78],
    [0.73, 0.78],
  ],
};

// Shared rounded-cube helper disposed per skin cache
function drawOutlinedCaravanNumeral(
  ctx: CanvasRenderingContext2D,
  value: number,
  size: number
): void {
  const cx = size * 0.5;
  const cy = size * 0.54;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(size * 0.58)}px "Outfit", "Arial Black", system-ui, sans-serif`;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  // Soft outer drop shadow for pop over windshield & luggage rack
  ctx.shadowColor = 'rgba(15, 23, 42, 0.72)';
  ctx.shadowBlur = size * 0.045;
  ctx.shadowOffsetY = size * 0.025;
  ctx.lineWidth = size * 0.095;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(String(value), cx, cy);

  // Clean shadow-free inner coral-orange bevel stroke
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = size * 0.032;
  ctx.strokeStyle = '#9a3412';
  ctx.strokeText(String(value), cx, cy);

  // Vibrant retro orange-red gradient fill matching the Caravan video
  const numGrad = ctx.createLinearGradient(0, cy - size * 0.24, 0, cy + size * 0.24);
  numGrad.addColorStop(0, '#ff8a2b');
  numGrad.addColorStop(0.45, '#ff4d1a');
  numGrad.addColorStop(1, '#dc2626');
  ctx.fillStyle = numGrad;
  ctx.fillText(String(value), cx, cy);

  // Subtle top glossy rim highlight inside numeral
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = size * 0.012;
  ctx.strokeText(String(value), cx, cy - size * 0.008);
  ctx.restore();
}

/**
 * Reconstructs the vintage Camper Van front/windshield face (faces 1, 2, 3, 5)
 * matching the attached CARAVAN video frames closely:
 * cream cabin frame, purple roof tarp peek, split sky-blue windshield with steering wheel,
 * amber-orange lower front nose, curved chrome grille, twin headlights, amber turn signals,
 * and chrome front bumper with bumperettes.
 */
function buildCaravanWindshieldTexture(value: number, maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Warm cream upper cabin base
  const bodyGrad = ctx.createLinearGradient(0, 0, 0, size);
  bodyGrad.addColorStop(0, '#fdfbf7');
  bodyGrad.addColorStop(0.55, '#f2ebe0');
  bodyGrad.addColorStop(1, '#dfd5c5');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle sky-blue roof rack side caps at top edges
  ctx.fillStyle = '#0284c7';
  ctx.beginPath();
  ctx.roundRect(size * 0.08, 0, size * 0.22, size * 0.075, [0, 0, 14, 14]);
  ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.roundRect(size * 0.72, 0, size * 0.21, size * 0.075, [0, 0, 14, 14]);
  ctx.fill();

  // Purple/violet folded roof blanket peeking on top-left windshield edge
  const tarpGrad = ctx.createLinearGradient(size * 0.1, size * 0.04, size * 0.48, size * 0.19);
  tarpGrad.addColorStop(0, '#8b5cf6');
  tarpGrad.addColorStop(0.5, '#a78bfa');
  tarpGrad.addColorStop(1, '#6d28d9');
  ctx.fillStyle = tarpGrad;
  ctx.beginPath();
  ctx.moveTo(size * 0.09, size * 0.055);
  ctx.lineTo(size * 0.48, size * 0.07);
  ctx.lineTo(size * 0.36, size * 0.185);
  ctx.lineTo(size * 0.12, size * 0.155);
  ctx.closePath();
  ctx.fill();

  // Orange-amber lower front camper apron
  const apronY = size * 0.54;
  const apronGrad = ctx.createLinearGradient(0, apronY, 0, size * 0.92);
  apronGrad.addColorStop(0, '#fb923c');
  apronGrad.addColorStop(0.42, '#f59e0b');
  apronGrad.addColorStop(1, '#ea580c');
  ctx.fillStyle = apronGrad;
  ctx.beginPath();
  ctx.moveTo(0, apronY + size * 0.02);
  ctx.quadraticCurveTo(size * 0.5, apronY - size * 0.04, size, apronY + size * 0.02);
  ctx.lineTo(size, size * 0.9);
  ctx.lineTo(0, size * 0.9);
  ctx.closePath();
  ctx.fill();

  // Subtle cream V-dip trim band between windshield & orange nose
  ctx.fillStyle = '#f8f4ed';
  ctx.beginPath();
  ctx.moveTo(size * 0.04, size * 0.525);
  ctx.quadraticCurveTo(size * 0.5, size * 0.635, size * 0.96, size * 0.525);
  ctx.lineTo(size * 0.96, size * 0.61);
  ctx.quadraticCurveTo(size * 0.5, size * 0.72, size * 0.04, size * 0.61);
  ctx.closePath();
  ctx.fill();

  // Outer rounded windshield rubber gasket
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.roundRect(size * 0.075, size * 0.11, size * 0.85, size * 0.43, size * 0.09);
  ctx.fill();

  // Inner glossy two-pane sky-blue / violet windshield glass
  const glassX = size * 0.095;
  const glassY = size * 0.13;
  const glassW = size * 0.81;
  const glassH = size * 0.39;
  const glassGrad = ctx.createLinearGradient(glassX, glassY, glassX + glassW, glassY + glassH);
  glassGrad.addColorStop(0, '#0284c7');
  glassGrad.addColorStop(0.32, '#38bdf8');
  glassGrad.addColorStop(0.55, '#7dd3fc');
  glassGrad.addColorStop(0.75, '#818cf8');
  glassGrad.addColorStop(1, '#4338ca');
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(glassX, glassY, glassW, glassH, size * 0.075);
  ctx.clip();
  ctx.fillStyle = glassGrad;
  ctx.fillRect(glassX, glassY, glassW, glassH);

  // Interior seat silhouettes & subtle steering wheel on left pane
  ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
  ctx.beginPath();
  ctx.roundRect(size * 0.16, size * 0.29, size * 0.2, size * 0.24, 18);
  ctx.roundRect(size * 0.64, size * 0.29, size * 0.2, size * 0.24, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
  ctx.lineWidth = size * 0.022;
  ctx.beginPath();
  ctx.arc(size * 0.27, size * 0.46, size * 0.075, Math.PI, Math.PI * 2);
  ctx.stroke();

  // Diagonal glossy glass highlight streaks
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.beginPath();
  ctx.moveTo(size * 0.14, size * 0.12);
  ctx.lineTo(size * 0.28, size * 0.12);
  ctx.lineTo(size * 0.13, size * 0.54);
  ctx.lineTo(size * 0.06, size * 0.54);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.moveTo(size * 0.54, size * 0.12);
  ctx.lineTo(size * 0.66, size * 0.12);
  ctx.lineTo(size * 0.48, size * 0.54);
  ctx.lineTo(size * 0.39, size * 0.54);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Classic split-windshield center divider bar (cream + chrome edge)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(size * 0.482, size * 0.115, size * 0.036, size * 0.42);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 3;
  ctx.strokeRect(size * 0.482, size * 0.115, size * 0.036, size * 0.42);

  // Dark rounded trapezoid front radiator grille with 4 chrome slats
  const gx = size * 0.27;
  const gy = size * 0.66;
  const gw = size * 0.46;
  const gh = size * 0.155;
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(gx - 8, gy - 8, gw + 16, gh + 16, 26);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.roundRect(gx, gy, gw, gh, 20);
  ctx.fill();

  ctx.fillStyle = '#cbd5e1';
  for (let i = 0; i < 4; i++) {
    const sy = gy + gh * (0.18 + i * 0.2);
    ctx.beginPath();
    ctx.roundRect(gx + 14, sy, gw - 28, size * 0.014, 4);
    ctx.fill();
  }

  // Twin round chrome headlights + bright bulb reflection
  const drawHeadlight = (hx: number, hy: number) => {
    const r = size * 0.068;
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(hx, hy, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, Math.PI * 2);
    ctx.fill();
    const hGrad = ctx.createRadialGradient(hx - r * 0.25, hy - r * 0.25, 2, hx, hy, r * 0.85);
    hGrad.addColorStop(0, '#ffffff');
    hGrad.addColorStop(0.65, '#cbd5e1');
    hGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = hGrad;
    ctx.beginPath();
    ctx.arc(hx, hy, r * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(hx - r * 0.25, hy - r * 0.25, r * 0.26, 0, Math.PI * 2);
    ctx.fill();
  };
  drawHeadlight(size * 0.145, size * 0.67);
  drawHeadlight(size * 0.855, size * 0.67);

  // Small amber turn signals directly beneath headlights
  const drawSignal = (sx: number, sy: number) => {
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.arc(sx, sy, size * 0.032, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff6b00';
    ctx.beginPath();
    ctx.arc(sx, sy, size * 0.022, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(sx - 3, sy - 3, size * 0.008, 0, Math.PI * 2);
    ctx.fill();
  };
  drawSignal(size * 0.115, size * 0.785);
  drawSignal(size * 0.885, size * 0.785);

  // Curved chrome front bumper along bottom edge
  const bGrad = ctx.createLinearGradient(0, size * 0.84, 0, size * 0.96);
  bGrad.addColorStop(0, '#f8fafc');
  bGrad.addColorStop(0.45, '#94a3b8');
  bGrad.addColorStop(0.8, '#e2e8f0');
  bGrad.addColorStop(1, '#475569');
  ctx.fillStyle = bGrad;
  ctx.beginPath();
  ctx.roundRect(size * 0.04, size * 0.855, size * 0.92, size * 0.088, 28);
  ctx.fill();

  // Dual vertical bumperettes
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(size * 0.25, size * 0.825, size * 0.06, size * 0.13, 12);
  ctx.roundRect(size * 0.69, size * 0.825, size * 0.06, size * 0.13, 12);
  ctx.fill();
  ctx.stroke();

  // Dark tire bottom peek under bumper
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, size * 0.945, size * 0.22, size * 0.06);
  ctx.fillRect(size * 0.78, size * 0.945, size * 0.22, size * 0.06);

  // Crisp subtle outer bezel frame sheen
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  // Giant bold Caravan outlined coral-orange numeral
  drawOutlinedCaravanNumeral(ctx, value, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Reconstructs Face 6: Caravan top roof luggage rack with leather suitcases,
 * brass buckles, blue rolled sleeping bag, yellow camp mat, and purple tarp.
 */
function buildCaravanRoofRackTexture(value: number, maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // White-cream camper roof perimeter
  ctx.fillStyle = '#ece6dc';
  ctx.fillRect(0, 0, size, size);

  // Dark charcoal recessed roof rack frame
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.roundRect(size * 0.07, size * 0.07, size * 0.86, size * 0.86, 36);
  ctx.fill();

  // Metallic rack grid rails
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 10;
  for (let i = 0; i < 4; i++) {
    const ry = size * (0.2 + i * 0.2);
    ctx.beginPath();
    ctx.moveTo(size * 0.08, ry);
    ctx.lineTo(size * 0.92, ry);
    ctx.stroke();
  }

  // Blue rolled sleeping bag along top edge
  const blueRoll = ctx.createLinearGradient(0, size * 0.09, 0, size * 0.27);
  blueRoll.addColorStop(0, '#38bdf8');
  blueRoll.addColorStop(0.5, '#0284c7');
  blueRoll.addColorStop(1, '#0c4a6e');
  ctx.fillStyle = blueRoll;
  ctx.beginPath();
  ctx.roundRect(size * 0.12, size * 0.1, size * 0.62, size * 0.17, 26);
  ctx.fill();

  // Yellow rolled camp mat along right side
  const yelRoll = ctx.createLinearGradient(size * 0.72, 0, size * 0.9, 0);
  yelRoll.addColorStop(0, '#fde047');
  yelRoll.addColorStop(0.55, '#f59e0b');
  yelRoll.addColorStop(1, '#b45309');
  ctx.fillStyle = yelRoll;
  ctx.beginPath();
  ctx.roundRect(size * 0.74, size * 0.16, size * 0.16, size * 0.66, 26);
  ctx.fill();

  // Vintage brown leather luggage suitcase centered
  const suitGrad = ctx.createLinearGradient(size * 0.14, size * 0.28, size * 0.74, size * 0.82);
  suitGrad.addColorStop(0, '#a16207');
  suitGrad.addColorStop(0.4, '#7c2d12');
  suitGrad.addColorStop(1, '#451a03');
  ctx.fillStyle = suitGrad;
  ctx.beginPath();
  ctx.roundRect(size * 0.13, size * 0.3, size * 0.58, size * 0.48, 28);
  ctx.fill();
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Twin leather straps & brass buckles
  ctx.fillStyle = '#451a03';
  ctx.fillRect(size * 0.24, size * 0.3, size * 0.065, size * 0.48);
  ctx.fillRect(size * 0.53, size * 0.3, size * 0.065, size * 0.48);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(size * 0.23, size * 0.5, size * 0.085, size * 0.065);
  ctx.fillRect(size * 0.52, size * 0.5, size * 0.085, size * 0.065);

  // Subtle purple blanket corner tuck
  ctx.fillStyle = '#8b5cf6';
  ctx.beginPath();
  ctx.moveTo(size * 0.08, size * 0.7);
  ctx.lineTo(size * 0.36, size * 0.9);
  ctx.lineTo(size * 0.08, size * 0.9);
  ctx.closePath();
  ctx.fill();

  drawOutlinedCaravanNumeral(ctx, value, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Reconstructs Face 4 (bottom undercarriage seen clearly in the video's bottom-right angle):
 * charcoal-dark metallic chassis frame with 4 corner rubber tires + silver alloy rims.
 */
function buildCaravanChassisTexture(value: number, maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Dark charcoal undercarriage
  const bg = ctx.createRadialGradient(size * 0.5, size * 0.5, 24, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, '#374151');
  bg.addColorStop(0.65, '#1f2937');
  bg.addColorStop(1, '#111827');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Metallic chassis cross-beams
  ctx.strokeStyle = '#4b5563';
  ctx.lineWidth = 24;
  ctx.strokeRect(size * 0.16, size * 0.16, size * 0.68, size * 0.68);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(size * 0.18, size * 0.5);
  ctx.lineTo(size * 0.82, size * 0.5);
  ctx.moveTo(size * 0.5, size * 0.18);
  ctx.lineTo(size * 0.5, size * 0.82);
  ctx.stroke();

  // 4 chunky corner rubber tires with bright silver alloy hubs
  const wheels: Array<[number, number]> = [
    [size * 0.15, size * 0.15],
    [size * 0.85, size * 0.15],
    [size * 0.15, size * 0.85],
    [size * 0.85, size * 0.85],
  ];
  for (const [wx, wy] of wheels) {
    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.arc(wx, wy, size * 0.135, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(wx, wy, size * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(wx, wy, size * 0.036, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle metallic chrome rim border
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, size - 10, size - 10);

  drawOutlinedCaravanNumeral(ctx, value, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function buildClassicFaceTexture(value: number, maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createRadialGradient(size * 0.36, size * 0.32, 10, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, '#ffffff');
  bg.addColorStop(0.72, '#f5f2ec');
  bg.addColorStop(1, '#dbd5ca');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255,255,255,0.68)';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  const r = value === 1 ? size * 0.118 : size * 0.088;
  const coords = PIP_COORDS[value] ?? PIP_COORDS[1];
  for (const [nx, ny] of coords) {
    const cx = nx * size;
    const cy = ny * size;
    ctx.beginPath();
    ctx.arc(cx, cy + 2, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fill();

    const pipGrad = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.32, r * 0.08, cx, cy, r);
    if (value === 1) {
      pipGrad.addColorStop(0, '#ff5252');
      pipGrad.addColorStop(0.42, '#dc2626');
      pipGrad.addColorStop(1, '#7f1d1d');
    } else {
      pipGrad.addColorStop(0, '#475569');
      pipGrad.addColorStop(0.45, '#111827');
      pipGrad.addColorStop(1, '#020617');
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = pipGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx - r * 0.32, cy - r * 0.32, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function buildRoyalGoldFaceTexture(value: number, maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createRadialGradient(size * 0.35, size * 0.3, 8, size * 0.5, size * 0.5, size * 0.78);
  bg.addColorStop(0, '#312e81');
  bg.addColorStop(0.55, '#1e1b4b');
  bg.addColorStop(1, '#09090b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Double gold bevel frame
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.5)';
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, size - 44, size - 44);

  const r = value === 1 ? size * 0.12 : size * 0.088;
  const coords = PIP_COORDS[value] ?? PIP_COORDS[1];
  for (const [nx, ny] of coords) {
    const cx = nx * size;
    const cy = ny * size;
    const g = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.08, cx, cy, r);
    g.addColorStop(0, '#fef9c3');
    g.addColorStop(0.45, '#facc15');
    g.addColorStop(1, '#a16207');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function buildDiceSkinAsset(skinId: string, maxAniso: number): BuiltDiceSkinAsset {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  if (skinId === 'caravan') {
    const geo = new RoundedBoxGeometry(1.18, 1.18, 1.18, 4, 0.19);
    geos.push(geo);

    const faceTextures = FACE_VALUES_ORDER.map((v) => {
      if (v === 6) return buildCaravanRoofRackTexture(6, maxAniso);
      if (v === 4) return buildCaravanChassisTexture(4, maxAniso);
      return buildCaravanWindshieldTexture(v, maxAniso);
    });
    texs.push(...faceTextures);

    const faceMaterials = faceTextures.map(
      (map) =>
        new THREE.MeshPhysicalMaterial({
          map,
          roughness: 0.24,
          metalness: 0.12,
          clearcoat: 0.92,
          clearcoatRoughness: 0.11,
          envMapIntensity: 0.95,
        })
    );
    mats.push(...faceMaterials);

    const body = new THREE.Mesh(geo, faceMaterials);
    group.add(body);

    // Subtle physical 3D corner bumper chrome rivets (8 corners) so highlights catch light in 3D spin
    const rivetGeo = new THREE.SphereGeometry(0.068, 10, 8);
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.92,
      roughness: 0.18,
    });
    geos.push(rivetGeo);
    mats.push(chromeMat);
    const cornerOffset = 0.51;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const rivet = new THREE.Mesh(rivetGeo, chromeMat);
          rivet.position.set(sx * cornerOffset, sy * cornerOffset, sz * cornerOffset);
          group.add(rivet);
        }
      }
    }

    // Subtle 3D silver roof-rack rails hugging the -Z face (face 6)
    const railGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.92, 8);
    railGeo.rotateZ(Math.PI / 2);
    geos.push(railGeo);
    for (const ry of [-0.42, 0.42]) {
      const rail = new THREE.Mesh(railGeo, chromeMat);
      rail.position.set(0, ry, -0.585);
      group.add(rail);
    }

    return {
      group,
      dispose: () => {
        geos.forEach((g) => g.dispose());
        mats.forEach((m) => m.dispose());
        texs.forEach((t) => t.dispose());
      },
    };
  }

  if (skinId === 'royal-gold') {
    const geo = new RoundedBoxGeometry(1.18, 1.18, 1.18, 3, 0.19);
    geos.push(geo);
    const faceTextures = FACE_VALUES_ORDER.map((v) => buildRoyalGoldFaceTexture(v, maxAniso));
    texs.push(...faceTextures);
    const faceMaterials = faceTextures.map(
      (map) =>
        new THREE.MeshPhysicalMaterial({
          map,
          roughness: 0.18,
          metalness: 0.55,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.15,
        })
    );
    mats.push(...faceMaterials);
    group.add(new THREE.Mesh(geo, faceMaterials));

    return {
      group,
      dispose: () => {
        geos.forEach((g) => g.dispose());
        mats.forEach((m) => m.dispose());
        texs.forEach((t) => t.dispose());
      },
    };
  }

  // Default 'classic' glossy ivory casino die
  const geo = new RoundedBoxGeometry(1.18, 1.18, 1.18, 3, 0.19);
  geos.push(geo);
  const faceTextures = FACE_VALUES_ORDER.map((v) => buildClassicFaceTexture(v, maxAniso));
  texs.push(...faceTextures);
  const faceMaterials = faceTextures.map(
    (map) =>
      new THREE.MeshPhysicalMaterial({
        map,
        roughness: 0.19,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 0.92,
      })
  );
  mats.push(...faceMaterials);
  group.add(new THREE.Mesh(geo, faceMaterials));

  return {
    group,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
