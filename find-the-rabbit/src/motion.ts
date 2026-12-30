// How everyone moves, and so where a tap finds them. Each keeps their own time
// (picked 2026-12-30: M1, M2 and M4, slowed down). The first crowds fidget, the
// middle ones hop about, and the last trades places.
//
// Everything follows from the round and the seconds into it, with whole-number
// arithmetic behind every choice, so everyone's crowd does the same things.

import { SIZE, WORLD, type Round, type Someone } from './rules';

export interface Pose {
  /** Their feet. */
  x: number;
  y: number;
  /** Stretch, from the feet. */
  sx: number;
  sy: number;
  /** Lean, in radians, about the feet. */
  lean: number;
  flip: boolean;
  /** Drawn from the smallest to the largest: whoever stands nearer, later. */
  depth: number;
}

const TAU = Math.PI * 2;
const unit = (n: number): number => Math.max(0, Math.min(1, n));
export const smooth = (n: number): number => { const u = unit(n); return u * u * (3 - 2 * u); };

/** A number from 0 to 1 that's always the same for this person and this occasion. */
export function luck(id: number, n: number): number {
  let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(n + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Room at the sides nobody's feet go into. */
const SIDE = 38;
const within = (x: number): number => Math.max(SIDE, Math.min(WORLD.w - SIDE, x));

/** One hop from 0 to 1: crouch, spring, stretch and land. */
export function hop(p: Pose, u: number, height: number): void {
  if (u <= 0 || u >= 1) return;
  if (u < 0.2) {
    const k = Math.sin((u / 0.2) * (Math.PI / 2));
    p.sy *= 1 - 0.13 * k;
    p.sx *= 1 + 0.1 * k;
  } else if (u < 0.8) {
    const v = (u - 0.2) / 0.6;
    p.y -= 4 * v * (1 - v) * height;
    const k = Math.abs(1 - 2 * v);
    p.sy *= 1 + 0.08 * k;
    p.sx *= 1 - 0.05 * k;
  } else {
    const k = Math.sin(((1 - u) / 0.2) * (Math.PI / 2));
    p.sy *= 1 - 0.12 * k;
    p.sx *= 1 + 0.08 * k;
  }
}

const standing = (c: Someone, t: number): Pose => {
  const breath = Math.sin(t * 2.1 + c.phase * TAU);
  return { x: c.x, y: c.y, sx: 1 - breath * 0.012, sy: 1 + breath * 0.02, lean: 0, flip: c.flip, depth: c.y };
};

/** Staying put: a tilt of the head, a duck, a look the other way. */
function fidget(c: Someone, t: number): Pose {
  const p = standing(c, t);
  const every = 4.2 + luck(c.id, 1) * 4;
  const at = t + c.phase * every;
  const n = Math.floor(at / every);
  const u = (at - n * every) / 1.4;
  if (u < 1) {
    const k = smooth(Math.min(u, 1 - u) * 3);
    const what = luck(c.id, n * 3 + 10);
    if (what < 0.45) p.lean = 0.1 * k * (luck(c.id, n * 3 + 11) < 0.5 ? 1 : -1);
    else if (what < 0.75) {
      p.sy *= 1 - 0.16 * k;
      p.sx *= 1 + 0.08 * k;
    } else hop(p, u, 6);
  }
  if (luck(c.id, Math.floor(n / 2) * 3 + 12) < 0.5) p.flip = !p.flip;
  return p;
}

/** A short hop to one side, a rest, and another. */
function hopping(c: Someone, t: number): Pose {
  const p = standing(c, t);
  const every = 3.6 + luck(c.id, 1) * 3.4;
  const at = t + c.phase * every;
  const n = Math.floor(at / every);
  const u = (at - n * every) / 0.95;
  const spot = (k: number): number => within(c.x + (luck(c.id, k + 20) - 0.5) * 34);
  const from = spot(n);
  const to = spot(n + 1);
  p.x = from + (to - from) * smooth((u - 0.2) / 0.6);
  p.flip = to < from;
  hop(p, u, 12);
  return p;
}

/** Seconds from one round of trades to the next, and how much of that a trade takes. */
const TRADE_EVERY = 4.8;
const TRADE_TAKES = 2.2;
/** Then the trades start over, so a game left open all day doesn't work out every one. */
const TRADES = 200;
interface Row { people: Someone[]; orders: number[][] }
const rowsOf = new WeakMap<Round, Map<number, Row>>();
function rowOf(round: Round, row: number): Row {
  let rows = rowsOf.get(round);
  if (!rows) rowsOf.set(round, rows = new Map());
  let r = rows.get(row);
  if (!r) {
    const people = round.crowd.filter((c) => c.row === row).sort((a, b) => a.x - b.x);
    rows.set(row, r = { people, orders: [people.map((_, i) => i)] });
  }
  return r;
}

/** Neighbours change places, one hopping over while the other ducks under. */
function trading(round: Round, c: Someone, t: number): Pose {
  const p = standing(c, t);
  const { people, orders } = rowOf(round, c.row);
  const at = (Math.max(0, t) / TRADE_EVERY + (c.row % 3) / 3) % TRADES;
  const n = Math.floor(at);
  while (orders.length <= n + 1) {
    const k = orders.length;
    const next = [...orders[k - 1]!];
    for (let i = (k + c.row) % 2; i + 1 < next.length; i += 2) {
      if (luck(i + c.row * 16, k) < 0.5) [next[i], next[i + 1]] = [next[i + 1]!, next[i]!];
    }
    orders.push(next);
  }
  const me = people.indexOf(c);
  const from = orders[n]!.indexOf(me);
  const to = orders[n + 1]!.indexOf(me);
  // In the last part of each turn, so a crowd that has just come in stands a moment first.
  const u = unit(((at - n) * TRADE_EVERY - (TRADE_EVERY - TRADE_TAKES)) / TRADE_TAKES);
  p.x = people[from]!.x + (people[to]!.x - people[from]!.x) * smooth((u - 0.2) / 0.6);
  if (to > from) {
    p.flip = false;
    hop(p, u, 17);
    p.depth += 0.5;
  } else if (to < from) {
    p.flip = true;
    p.sy *= 1 - 0.12 * 4 * u * (1 - u);
    p.y -= Math.abs(Math.sin(u * Math.PI * 3)) * 2;
  }
  return p;
}

/** How someone stands `t` seconds into a round. `still`: for players who've asked for less motion, nobody moves. */
export function poseOf(round: Round, c: Someone, t: number, still = false): Pose {
  if (still) return { x: c.x, y: c.y, sx: 1, sy: 1, lean: 0, flip: c.flip, depth: c.y };
  return round.motion === 'fidget' ? fidget(c, t) : round.motion === 'hops' ? hopping(c, t) : trading(round, c, t);
}

/**
 * Running on or off at the side they're nearer: `gone` is 0 in their place and
 * 1 out of sight, `out` how far past the crowd's own edges the screen goes.
 */
export function running(p: Pose, c: Someone, gone: number, out: number, away: boolean): void {
  if (gone <= 0) return;
  const right = c.x > WORLD.w / 2;
  const edge = right ? WORLD.w + out + SIZE.w * 0.6 : -out - SIZE.w * 0.6;
  // Not all at once: the nearest to a side is first out and last in.
  const reach = Math.abs(edge - c.x) / (WORLD.w / 2 + out + SIZE.w * 0.6);
  const wait = 0.28 * reach * (0.6 + 0.8 * c.phase);
  const u = unit((gone - Math.min(0.3, wait)) / 0.7);
  if (u <= 0) return;
  p.x += (edge - p.x) * (away ? u ** 1.5 : smooth(u) * 0.35 + u * 0.65);
  p.flip = away ? !right : right;
  const steps = u * (4 + 3 * reach);
  const v = steps - Math.floor(steps);
  p.y -= 4 * v * (1 - v) * 13;
  p.sy *= 1 + 0.07 * Math.cos(v * TAU);
  p.sx *= 1 - 0.04 * Math.cos(v * TAU);
  p.lean = (right ? 1 : -1) * (away ? 1 : -1) * 0.1;
}

/** Who is under a tap. Near enough to the target counts, even with someone's ear in the way. */
export function hit(round: Round, t: number, x: number, y: number, still = false): Someone | null {
  const { target, crowd } = round;
  const mine = poseOf(round, target, t, still);
  if (Math.hypot(x - mine.x, y - (mine.y - SIZE.h * 0.42)) < 27 || inside(target, mine, x, y, 23)) return target;
  const people = crowd.map((c) => [c, poseOf(round, c, t, still)] as const).sort((a, b) => b[1].depth - a[1].depth);
  return people.find(([c, p]) => inside(c, p, x, y, 24))?.[0] ?? null;
}
function inside(c: Someone, p: Pose, x: number, y: number, wide: number): boolean {
  const tall = (c.looks.kind === 'rabbit' ? SIZE.h : SIZE.h * 0.84) * p.sy;
  return Math.abs(x - p.x) < wide && y < p.y + 3 && y > p.y - tall;
}
