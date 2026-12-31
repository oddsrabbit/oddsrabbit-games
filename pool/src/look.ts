// How the table, the balls and the cue are drawn: green cloth, walnut and brass
// (picked 2026-12-30 over a lawn, a neon and a paper table). Everything is in
// the table's own millimetres; board.ts sets the scale.

import { CORNER, H, R, SIDE, W } from './physics';

/** Wood round the bed. */
export const RAIL = 104;

/** The six holes as drawn, in the order of the pockets in physics.ts: all one size. */
export const HOLE = 52;
/** The brass round each. */
export const RIM = 9;
export const HOLES: readonly (readonly [x: number, y: number])[] = [
  [-26, -26], [W + 26, -26], [-43, H / 2], [W + 43, H / 2], [-26, H + 26], [W + 26, H + 26],
];

export const LOOK = {
  cloth: '#1d7a55',
  cushion: '#15623f',
  /** The line along the cushion's nose. */
  nose: '#2b9368',
  wood: ['#7a4a2a', '#54301a'],
  hole: '#0c0a09',
  /** Round each hole, and the dots along the wood. */
  rim: '#c9a35a',
  sight: '#ecd9a8',
  line: 'rgb(255 255 255 / 0.22)',
  guide: '#ffffff',
  bad: '#ff8a7a',
  /** 1 to 7, and 9 to 15 again as stripes. */
  colors: ['#f2c230', '#2457c5', '#d8342c', '#6b3fa0', '#ef7d22', '#1f8a4c', '#8d2430'],
  ivory: '#fbf6e8',
  black: '#17161a',
  cue: { tip: '#4a78a8', shaft: '#e6c48c', butt: '#4a2416' },
  shadow: 'rgb(0 0 0 / 0.34)',
};

function glow(g: CanvasRenderingContext2D): void {
  const light = g.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, H * 0.62);
  light.addColorStop(0, 'rgb(255 255 255 / 0.16)');
  light.addColorStop(1, 'rgb(0 0 0 / 0.28)');
  g.fillStyle = light;
  g.fillRect(-80, -80, W + 160, H + 160);
}

function shape(g: CanvasRenderingContext2D, points: [number, number][]): void {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

/** Everything that doesn't move. */
export function drawTable(g: CanvasRenderingContext2D): void {
  const wood = g.createLinearGradient(-RAIL, 0, W + RAIL, 0);
  wood.addColorStop(0, LOOK.wood[0]!);
  wood.addColorStop(0.5, LOOK.wood[1]!);
  wood.addColorStop(1, LOOK.wood[0]!);
  g.fillStyle = wood;
  g.beginPath();
  g.roundRect(-RAIL, -RAIL, W + RAIL * 2, H + RAIL * 2, 76);
  g.fill();
  // The bed runs under the cushions and into the mouths.
  g.save();
  g.beginPath();
  g.rect(-46, -46, W + 92, H + 92);
  g.clip();
  g.fillStyle = LOOK.cloth;
  g.fillRect(-46, -46, W + 92, H + 92);
  glow(g);
  g.restore();

  g.strokeStyle = LOOK.line;
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(0, H * 0.75);
  g.lineTo(W, H * 0.75);
  g.stroke();
  g.fillStyle = LOOK.line;
  g.beginPath();
  g.arc(W / 2, H * 0.25, 9, 0, 7);
  g.fill();

  HOLES.forEach(([x, y]) => {
    g.fillStyle = LOOK.hole;
    g.strokeStyle = LOOK.rim;
    g.lineWidth = RIM;
    g.beginPath();
    g.arc(x, y, HOLE, 0, 7);
    g.fill();
    g.stroke();
  });
  const c = CORNER;
  const s = SIDE;
  const cushions: [number, number][][] = [[[c, 0], [W - c, 0], [W - c + 47, -40], [c - 47, -40]], [[c, H], [W - c, H], [W - c + 47, H + 40], [c - 47, H + 40]]];
  for (const [x, out] of [[0, -1], [W, 1]] as const) {
    cushions.push([[x, c], [x, H / 2 - s], [x + out * 42, H / 2 - s + 11], [x + out * 40, c - 47]]);
    cushions.push([[x, H - c], [x, H / 2 + s], [x + out * 42, H / 2 + s - 11], [x + out * 40, H - c + 47]]);
  }
  g.lineJoin = 'round';
  for (const points of cushions) {
    shape(g, points);
    g.fillStyle = LOOK.cushion;
    g.fill();
    g.strokeStyle = LOOK.nose;
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(...points[0]!);
    g.lineTo(...points[1]!);
    g.stroke();
  }
  g.fillStyle = LOOK.sight;
  const dot = (x: number, y: number): void => {
    g.beginPath();
    g.arc(x, y, 7, 0, 7);
    g.fill();
  };
  for (const k of [1, 2, 3]) for (const y of [-71, H + 71]) dot((W / 4) * k, y);
  for (const k of [1, 2, 3, 5, 6, 7]) for (const x of [-71, W + 71]) dot(x, (H / 8) * k);
}

// ---- balls, drawn as real spheres so they can be seen to roll

/** A ball's turn, as three rows: which way its own x, y and z point. */
export type Turn = number[];
export const FACING: Turn = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Rolled a distance along the table. */
export function rolled(m: Turn, dx: number, dy: number): Turn {
  const far = Math.hypot(dx, dy);
  if (far < 1e-6) return m;
  const angle = far / R;
  // About the axis lying across the way it rolls.
  const ax = -dy / far;
  const ay = dx / far;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = 1 - c;
  const q = [c + ax * ax * k, ax * ay * k, ay * s, ax * ay * k, c + ay * ay * k, -ax * s, -ay * s, ax * s, c];
  const out: Turn = [];
  for (let r = 0; r < 3; r++) for (let j = 0; j < 3; j++) out.push(q[r * 3]! * m[j]! + q[r * 3 + 1]! * m[3 + j]! + q[r * 3 + 2]! * m[6 + j]!);
  return out;
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** The number printed on each ball. The cue ball is plain. */
const PRINT = 64;
let prints: Uint8ClampedArray[] | null = null;
function printed(ball: number): Uint8ClampedArray {
  prints ??= Array.from({ length: 16 }, (_, n) => {
    const c = document.createElement('canvas');
    c.width = c.height = PRINT;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#fff';
    if (n) {
      g.font = `800 ${n > 9 ? 40 : 50}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(n), 32, 35);
    }
    const data = g.getImageData(0, 0, PRINT, PRINT).data;
    return new Uint8ClampedArray(Array.from({ length: PRINT * PRINT }, (__, i) => data[i * 4 + 3]!));
  });
  return prints[ball]!;
}

/** Paints one ball into a square canvas. */
export function paintBall(canvas: HTMLCanvasElement, size: number, ball: number, turn: Turn): void {
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const image = g.createImageData(size, size);
  const px = image.data;
  const ivory = rgb(LOOK.ivory);
  const paint = ball === 0 ? ivory : ball === 8 ? rgb(LOOK.black) : rgb(LOOK.colors[(ball - 1) % 8]!);
  const dark = rgb(LOOK.black);
  const print = printed(ball);
  const half = size / 2;
  const radius = half - 0.5;
  // The number's disc, and half the stripe's width, on a ball one unit in radius.
  const disc = 0.5;
  for (let py = 0; py < size; py++) {
    for (let qx = 0; qx < size; qx++) {
      const u = (qx + 0.5 - half) / radius;
      const v = (py + 0.5 - half) / radius;
      const far = Math.sqrt(u * u + v * v);
      const cover = Math.min(1, (1 - far) * radius + 0.5);
      if (cover <= 0) continue;
      const w = Math.sqrt(Math.max(0, 1 - far * far));
      const bx = u * turn[0]! + v * turn[3]! + w * turn[6]!;
      const by = u * turn[1]! + v * turn[4]! + w * turn[7]!;
      const bz = u * turn[2]! + v * turn[5]! + w * turn[8]!;
      let color = ball > 8 && Math.abs(by) > 0.56 ? ivory : paint;
      const near = Math.sqrt(bx * bx + by * by);
      if (near < disc) {
        color = ivory;
        const tx = Math.floor(((bz < 0 ? -bx : bx) / disc) * 0.5 * PRINT * 0.96 + PRINT / 2);
        const ty = Math.floor((by / disc) * 0.5 * PRINT * 0.96 + PRINT / 2);
        if (print[ty * PRINT + tx]! > 110) color = dark;
      }
      let [r, gg, b] = color;
      const shade = 1 - 0.5 * Math.max(0, 1 - (0.75 * w - 0.32 * u - 0.45 * v + 0.35));
      const hx = u + 0.36;
      const hy = v + 0.44;
      const shine = Math.max(0, 1 - (hx * hx + hy * hy) * 9) * 0.85;
      r = r * shade + (255 - r * shade) * shine;
      gg = gg * shade + (255 - gg * shade) * shine;
      b = b * shade + (255 - b * shade) * shine;
      const i = (py * size + qx) * 4;
      px[i] = r;
      px[i + 1] = gg;
      px[i + 2] = b;
      px[i + 3] = cover * 255;
    }
  }
  g.putImageData(image, 0, 0);
}

/** The cue, its tip at the origin and the rest of it along +x. `shadow`: only the shadow it throws. */
export function drawCue(g: CanvasRenderingContext2D, shadow = false): void {
  const long = 940;
  const part = (from: number, to: number, color: string): void => {
    const wide = (x: number): number => 6.5 + (x / long) * 9;
    g.fillStyle = color;
    shape(g, [[from, -wide(from)], [to, -wide(to)], [to, wide(to)], [from, wide(from)]]);
    g.fill();
  };
  if (shadow) {
    part(0, long, LOOK.shadow);
    return;
  }
  part(0, 14, LOOK.cue.tip);
  part(14, long * 0.66, LOOK.cue.shaft);
  part(long * 0.66, long, LOOK.cue.butt);
}

/** A still table in a canvas of its own, whole: the preview on a row, and the first screen. `lying`: on its side. */
export function tablePicture(balls: ([number, number] | null)[], width: number, lying = false): HTMLCanvasElement {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const whole = (lying ? H : W) + RAIL * 2;
  const tall = (lying ? W : H) + RAIL * 2;
  const k = (width / whole) * dpr;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(whole * k);
  canvas.height = Math.round(tall * k);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${(tall * width) / whole}px`;
  const g = canvas.getContext('2d')!;
  if (lying) g.setTransform(0, -k, k, 0, RAIL * k, (W + RAIL) * k);
  else g.setTransform(k, 0, 0, k, RAIL * k, RAIL * k);
  drawTable(g);
  const sprite = document.createElement('canvas');
  balls.forEach((b, i) => {
    if (!b) return;
    paintBall(sprite, Math.max(6, Math.round(R * 2 * k)), i, tilt(i));
    g.fillStyle = LOOK.shadow;
    g.beginPath();
    g.arc(b[0] / 100 + 6, b[1] / 100 + 9, R, 0, 7);
    g.fill();
    g.save();
    g.translate(b[0] / 100, b[1] / 100);
    // Upright whichever way the table lies.
    if (lying) g.rotate(Math.PI / 2);
    g.drawImage(sprite, -R, -R, R * 2, R * 2);
    g.restore();
  });
  return canvas;
}

/** A few balls on their own, by where each stands in pixels. */
export function ballPicture(w: number, h: number, size: number, at: [ball: number, x: number, y: number][]): HTMLCanvasElement {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sprite = document.createElement('canvas');
  for (const [ball, x, y] of at) {
    g.fillStyle = LOOK.shadow;
    g.beginPath();
    g.arc(x + size * 0.07, y + size * 0.13, size / 2, 0, 7);
    g.fill();
    paintBall(sprite, Math.round(size * dpr), ball, tilt(ball));
    g.drawImage(sprite, x - size / 2, y - size / 2, size, size);
  }
  return canvas;
}

/** How each ball lies before it has rolled: a little turned, its number still in sight. */
export function tilt(ball: number): Turn {
  return rolled(rolled(FACING, ((ball * 37) % 17) - 8, 0), 0, ((ball * 53) % 15) - 7);
}
