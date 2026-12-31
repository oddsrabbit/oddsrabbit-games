// The picture above the list of games: a few balls lying anywhere on the cloth,
// somewhere new each time the game is opened. They're always whole, and clear of
// each other, the buttons and the sheet below.

import { LOOK, paintBall, rolled, tilt, type Turn } from './look';

/** Taller than the band ever is: its bottom is the band's. */
const TALL = 284;
/** Where the sheet's top edge is, and the top of the shortest band. */
const SHEET = 260;
const TOP = 134;
const SIZE = 44;
/** Picked 2026-12-31, over two and three. */
const COUNT = 5;
/** The app's back button at the left, ours at the right, down to here. */
const BUTTONS = 184;
const LEFT = 60;
const RIGHT = 98;
/** The page's column is no wider. */
const COLUMN = 640;

export interface Lying { ball: number; x: number; y: number; turn: Turn }

/** One throw. Null when there was no room left for one of them. */
function thrown(count: number, width: number, random: () => number): Lying[] | null {
  const half = SIZE / 2;
  const rack = Array.from({ length: 16 }, (_, i) => i);
  const out: Lying[] = [];
  while (out.length < count) {
    // The roomiest of a handful of tries, so they spread out without looking placed.
    let best: { x: number; y: number } | null = null;
    let most = SIZE * 1.18;
    for (let i = 0; i < 24; i++) {
      const x = half + 12 + random() * (width - SIZE - 24);
      const y = TOP + half + 6 + random() * (SHEET - TOP - SIZE - 18);
      if (y - half < BUTTONS && (x - half < LEFT || x + half > width - RIGHT)) continue;
      const room = Math.min(...out.map((b) => Math.hypot(b.x - x, b.y - y)), 9999);
      if (room <= most) continue;
      most = room;
      best = { x, y };
    }
    if (!best) return null;
    const ball = rack.splice(Math.floor(random() * rack.length), 1)[0]!;
    // Turned a little any way, its number still in sight.
    const turn = rolled(rolled(tilt(ball), (random() - 0.5) * 18, 0), 0, (random() - 0.5) * 18);
    out.push({ ball, ...best, turn });
  }
  return out;
}

/** Places for `count` balls on a band this wide, or fewer if they won't fit. `x` is from its left edge. */
export function scatter(count: number, width: number, random: () => number): Lying[] {
  for (let n = count; n > 0; n--) {
    for (let i = 0; i < 20; i++) {
      const balls = thrown(n, width, random);
      if (balls) return balls;
    }
  }
  return [];
}

export function band(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  const sprite = document.createElement('canvas');
  let drawn = 0;
  const draw = (): void => {
    const width = Math.min(COLUMN, innerWidth);
    if (width === drawn) return;
    drawn = width;
    const dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = TALL * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${TALL}px`;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const { ball, x, y, turn } of scatter(COUNT, width, Math.random)) {
      g.fillStyle = LOOK.shadow;
      g.beginPath();
      g.arc(x + 3, y + 6, SIZE / 2, 0, 7);
      g.fill();
      paintBall(sprite, Math.round(SIZE * dpr), ball, turn);
      g.drawImage(sprite, x - SIZE / 2, y - SIZE / 2, SIZE, SIZE);
    }
  };
  draw();
  // A phone turned on its side, or a window made narrower.
  addEventListener('resize', draw);
  return canvas;
}
