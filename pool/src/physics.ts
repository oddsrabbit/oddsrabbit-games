// What a shot does to the balls. The server plays every shot again with its own
// copy (PoolPhysics.php in the web repo) and has the last word, so the two must
// agree to the last bit. For that, this file may use only + - * /, Math.sqrt,
// Math.floor and comparisons, in the same order as the PHP. No sin, cos,
// atan2, pow or hypot: browsers and PHP round those differently.
//
// Any change here changes the result of shots in games under way. Ship it as a
// new PHYSICS number, server first, and keep the old one for old games.
//
// Millimetres and seconds. x runs across the table, y down it. Between shots
// positions are whole hundredths of a millimetre, so nothing builds up.

export const PHYSICS = 1;

/** The bed of a 7-foot table, cushion to cushion. */
export const W = 990;
export const H = 1980;
export const R = 28.5;
/** Hundredths of a millimetre in one. */
export const UNIT = 100;

/** A place in hundredths of a millimetre, or null for a ball that's off the table. */
export type Spot = [x: number, y: number] | null;

export interface Shot {
  /** Which way, in whole numbers. Only the direction counts. */
  dx: number;
  dy: number;
  /** 1 to 1000. */
  power: number;
  /** -100 to 100: left and right of the ball's middle, and below and above it. */
  side: number;
  follow: number;
}

export interface Outcome {
  balls: Spot[];
  /** The first ball the cue ball touched, 0 for none. */
  first: number;
  /** Whether anything touched a cushion after that. */
  rail: boolean;
  /** In the order they dropped. */
  potted: [ball: number, pocket: number][];
}

/** For showing a shot: told of every step and every knock. Never changes the result. */
export interface Watcher {
  step(time: number, x: readonly number[], y: readonly number[], on: readonly boolean[]): void;
  knock(time: number, kind: 'ball' | 'rail' | 'pot', speed: number, ball: number, pocket: number): void;
}

const D = R * 2;
/** Friction: how fast a sliding ball, a rolling one, and side spin slow down. */
const SLIDE = 1962;
const ROLL = 200;
const TWIST = 320;
/** How much of the speed is left after two balls meet, and after a cushion. */
const BOUNCE_BALL = 0.95;
const BOUNCE_RAIL = 0.78;
const GRIP_RAIL = 0.16;
/** The longest step, in distance and in time. */
const REACH = 10;
const TICK = 0.01;
/** Nothing real takes this many steps. */
const MOST = 40000;

/** Where cushions stop for a corner pocket and for a side pocket. */
export const CORNER = 88;
export const SIDE = 66;

/** Middle x and y, and how near it a ball's middle drops. */
export const POCKETS: readonly (readonly [number, number, number])[] = [
  [-30, -30, 62], [W + 30, -30, 62],
  [-45, H / 2, 52], [W + 45, H / 2, 52],
  [-30, H + 30, 62], [W + 30, H + 30, 62],
];

/** Cushion faces: two ends, the way the face looks, and its length. */
export const FACES: number[][] = [];
/** The corners of the cushions. */
export const TIPS: number[][] = [];

function face(ax: number, ay: number, bx: number, by: number, px: number, py: number): void {
  const ex = bx - ax;
  const ey = by - ay;
  const long = Math.sqrt(ex * ex + ey * ey);
  let nx = -ey / long;
  let ny = ex / long;
  if ((px - ax) * nx + (py - ay) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  FACES.push([ax, ay, ex / long, ey / long, nx, ny, long]);
}
face(CORNER, 0, W - CORNER, 0, W / 2, H / 2);
face(CORNER, H, W - CORNER, H, W / 2, H / 2);
for (const x of [0, W]) {
  face(x, CORNER, x, H / 2 - SIDE, W / 2, H / 2);
  face(x, H / 2 + SIDE, x, H - CORNER, W / 2, H / 2);
}
for (const x of [0, W]) {
  const out = x === 0 ? -1 : 1;
  for (const y of [0, H]) {
    const off = y === 0 ? -1 : 1;
    const px = x + out * 30;
    const py = y + off * 30;
    face(x - out * CORNER, y, x - out * (CORNER - 47), y + off * 37, px, py);
    face(x, y - off * CORNER, x + out * 37, y - off * (CORNER - 47), px, py);
    TIPS.push([x - out * CORNER, y], [x, y - off * CORNER]);
  }
  for (const off of [-1, 1]) {
    face(x, H / 2 + off * SIDE, x + out * 44, H / 2 + off * (SIDE - 11), x + out * 45, H / 2);
    TIPS.push([x, H / 2 + off * SIDE]);
  }
}

/** The cue ball's speed off the cue. */
export function speedOf(power: number): number {
  const p = power / 1000;
  return 90 + p * (2300 + p * 4700);
}

export function simulate(spots: readonly Spot[], shot: Shot, watch?: Watcher): Outcome {
  const n = spots.length;
  const x: number[] = [];
  const y: number[] = [];
  // Speed, the speed its spin would roll it at, and its side spin at the rim.
  const vx: number[] = [];
  const vy: number[] = [];
  const rx: number[] = [];
  const ry: number[] = [];
  const s: number[] = [];
  const on: boolean[] = [];
  const moving: boolean[] = [];
  const rolling: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const p = spots[i] ?? null;
    x.push(p === null ? 0 : p[0] / UNIT);
    y.push(p === null ? 0 : p[1] / UNIT);
    vx.push(0);
    vy.push(0);
    rx.push(0);
    ry.push(0);
    s.push(0);
    on.push(p !== null);
    moving.push(false);
    rolling.push(false);
  }
  const potted: [number, number][] = [];
  let first = 0;
  let rail = false;

  const aim = Math.sqrt(shot.dx * shot.dx + shot.dy * shot.dy);
  const speed = speedOf(shot.power);
  vx[0] = (shot.dx / aim) * speed;
  vy[0] = (shot.dy / aim) * speed;
  const top = (shot.follow / 100) * 1.1;
  rx[0] = vx[0]! * top;
  ry[0] = vy[0]! * top;
  s[0] = (shot.side / 100) * speed * 1.1;
  moving[0] = true;

  let time = 0;
  watch?.step(time, x, y, on);
  for (let count = 0; count < MOST; count++) {
    let fastest = -1;
    for (let i = 0; i < n; i++) {
      if (!moving[i]) continue;
      const v = vx[i]! * vx[i]! + vy[i]! * vy[i]!;
      if (v > fastest) fastest = v;
    }
    if (fastest < 0) break;
    fastest = Math.sqrt(fastest);
    let dt = TICK;
    if (fastest * dt > REACH) dt = REACH / fastest;

    // The first thing to happen in this step, if anything does.
    let kind = 0;
    let a = 0;
    let b = 0;
    let nx = 0;
    let ny = 0;
    const near = D + REACH * 2 + 1;
    const edge = R + REACH + 1;
    for (let i = 0; i < n; i++) {
      if (!moving[i]) continue;
      for (let j = 0; j < n; j++) {
        if (j === i || !on[j] || (moving[j] && j < i)) continue;
        const dx = x[j]! - x[i]!;
        if (dx > near || dx < -near) continue;
        const dy = y[j]! - y[i]!;
        if (dy > near || dy < -near) continue;
        const wx = vx[j]! - vx[i]!;
        const wy = vy[j]! - vy[i]!;
        const along = dx * wx + dy * wy;
        if (along >= -0.5) continue;
        const gap = dx * dx + dy * dy - D * D;
        let when = 0;
        if (gap > 0) {
          const ww = wx * wx + wy * wy;
          const under = along * along - ww * gap;
          if (under < 0) continue;
          when = (-along - Math.sqrt(under)) / ww;
        }
        if (when < dt) {
          dt = when;
          kind = 1;
          a = i;
          b = j;
        }
      }
      if (x[i]! > edge && x[i]! < W - edge && y[i]! > edge && y[i]! < H - edge) continue;
      for (let f = 0; f < FACES.length; f++) {
        const q = FACES[f]!;
        const toward = vx[i]! * q[4]! + vy[i]! * q[5]!;
        if (toward >= -0.01) continue;
        const px = x[i]! - q[0]!;
        const py = y[i]! - q[1]!;
        const far = px * q[4]! + py * q[5]!;
        if (far < -R) continue;
        let when = 0;
        if (far > R) when = (far - R) / -toward;
        if (when >= dt) continue;
        const at = (px + vx[i]! * when) * q[2]! + (py + vy[i]! * when) * q[3]!;
        if (at < 0 || at > q[6]!) continue;
        dt = when;
        kind = 2;
        a = i;
        nx = q[4]!;
        ny = q[5]!;
      }
      for (let f = 0; f < TIPS.length; f++) {
        const q = TIPS[f]!;
        const dx = q[0]! - x[i]!;
        if (dx > near || dx < -near) continue;
        const dy = q[1]! - y[i]!;
        if (dy > near || dy < -near) continue;
        const along = -(dx * vx[i]! + dy * vy[i]!);
        if (along >= -0.5) continue;
        const gap = dx * dx + dy * dy - R * R;
        let when = 0;
        if (gap > 0) {
          const ww = vx[i]! * vx[i]! + vy[i]! * vy[i]!;
          const under = along * along - ww * gap;
          if (under < 0) continue;
          when = (-along - Math.sqrt(under)) / ww;
        }
        if (when < dt) {
          dt = when;
          kind = 3;
          a = i;
          b = f;
        }
      }
    }

    // Move everything on by that long.
    time = time + dt;
    for (let i = 0; i < n; i++) {
      if (!moving[i]) continue;
      x[i] = x[i]! + vx[i]! * dt;
      y[i] = y[i]! + vy[i]! * dt;
      if (rolling[i]) {
        const v = Math.sqrt(vx[i]! * vx[i]! + vy[i]! * vy[i]!);
        const lost = ROLL * dt;
        if (v <= lost) {
          vx[i] = 0;
          vy[i] = 0;
          moving[i] = false;
          rolling[i] = false;
        } else {
          const kept = 1 - lost / v;
          vx[i] = vx[i]! * kept;
          vy[i] = vy[i]! * kept;
        }
        rx[i] = vx[i]!;
        ry[i] = vy[i]!;
      } else {
        const ux = vx[i]! - rx[i]!;
        const uy = vy[i]! - ry[i]!;
        const slip = Math.sqrt(ux * ux + uy * uy);
        if (slip <= 3.5 * SLIDE * dt || slip < 0.001) {
          vx[i] = vx[i]! - (ux * 2) / 7;
          vy[i] = vy[i]! - (uy * 2) / 7;
          rx[i] = vx[i]!;
          ry[i] = vy[i]!;
          rolling[i] = true;
        } else {
          const k = (SLIDE * dt) / slip;
          vx[i] = vx[i]! - ux * k;
          vy[i] = vy[i]! - uy * k;
          rx[i] = rx[i]! + ux * k * 2.5;
          ry[i] = ry[i]! + uy * k * 2.5;
        }
      }
      const spin = TWIST * dt;
      if (s[i]! > spin) s[i] = s[i]! - spin;
      else if (s[i]! < -spin) s[i] = s[i]! + spin;
      else s[i] = 0;
    }

    if (kind === 1) {
      const dx = x[b]! - x[a]!;
      const dy = y[b]! - y[a]!;
      const far = Math.sqrt(dx * dx + dy * dy);
      nx = dx / far;
      ny = dy / far;
      const hard = (vx[a]! - vx[b]!) * nx + (vy[a]! - vy[b]!) * ny;
      if (hard > 0) {
        const push = ((1 + BOUNCE_BALL) / 2) * hard;
        vx[a] = vx[a]! - push * nx;
        vy[a] = vy[a]! - push * ny;
        vx[b] = vx[b]! + push * nx;
        vy[b] = vy[b]! + push * ny;
        moving[a] = true;
        moving[b] = true;
        rolling[a] = false;
        rolling[b] = false;
        watch?.knock(time, 'ball', hard, a, -1);
      }
      if (first === 0) {
        if (a === 0) first = b;
        else if (b === 0) first = a;
      }
    } else if (kind > 1) {
      if (kind === 3) {
        const dx = x[a]! - TIPS[b]![0]!;
        const dy = y[a]! - TIPS[b]![1]!;
        const far = Math.sqrt(dx * dx + dy * dy);
        nx = dx / far;
        ny = dy / far;
      }
      const into = vx[a]! * nx + vy[a]! * ny;
      if (into < 0) {
        const tx = -ny;
        const ty = nx;
        const back = -BOUNCE_RAIL * into;
        let past = vx[a]! * tx + vy[a]! * ty;
        const most = -GRIP_RAIL * (1 + BOUNCE_RAIL) * into;
        let grip = (-(past - s[a]!) * 2) / 7;
        if (grip > most) grip = most;
        if (grip < -most) grip = -most;
        past = past + grip;
        s[a] = s[a]! - grip * 2.5;
        const roll = rx[a]! * tx + ry[a]! * ty;
        vx[a] = back * nx + past * tx;
        vy[a] = back * ny + past * ty;
        rx[a] = back * 0.35 * nx + roll * tx;
        ry[a] = back * 0.35 * ny + roll * ty;
        moving[a] = true;
        rolling[a] = false;
        watch?.knock(time, 'rail', -into, a, -1);
      }
      if (first !== 0) rail = true;
    }

    for (let i = 0; i < n; i++) {
      if (!moving[i]) continue;
      if (x[i]! > R && x[i]! < W - R && y[i]! > R && y[i]! < H - R) continue;
      // Past the cushions there's nowhere else to be: the nearest pocket has it.
      const lost = x[i]! < -75 || x[i]! > W + 75 || y[i]! < -75 || y[i]! > H + 75;
      let into = -1;
      let best = 0;
      for (let p = 0; p < POCKETS.length; p++) {
        const q = POCKETS[p]!;
        const dx = x[i]! - q[0];
        const dy = y[i]! - q[1];
        const far = dx * dx + dy * dy;
        if (!lost && far >= q[2] * q[2]) continue;
        if (into < 0 || far < best) {
          into = p;
          best = far;
        }
      }
      if (into < 0) continue;
      watch?.knock(time, 'pot', Math.sqrt(vx[i]! * vx[i]! + vy[i]! * vy[i]!), i, into);
      on[i] = false;
      moving[i] = false;
      vx[i] = 0;
      vy[i] = 0;
      potted.push([i, into]);
    }
    watch?.step(time, x, y, on);
  }

  const balls: Spot[] = [];
  for (let i = 0; i < n; i++) {
    balls.push(on[i] ? [Math.floor(x[i]! * UNIT + 0.5), Math.floor(y[i]! * UNIT + 0.5)] : null);
  }
  return { balls, first, rail, potted };
}
