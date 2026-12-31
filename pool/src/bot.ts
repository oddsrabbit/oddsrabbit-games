// The computer opponent. It lines up every ball with every pocket, tries the
// likeliest shots on a copy of the table, and then misses the way people do:
// a small error in the aim, which long shots and thin cuts punish most.

import { H, POCKETS, R, UNIT, W, type Spot } from './physics';
import { CUE_START, HEAD, allowed, canPlace, rules, targetOf, type Move, type State, type Target } from './rules';

interface Level { id: string; name: string; blurb: string; /** Aim error, in radians. */ error: number; /** Lines it tries, and whether it plans where the cue ball stops. */ lines: number; plans: boolean }
export const LEVELS: Level[] = [
  { id: 'easy', name: 'Easy', blurb: 'Misses plenty. You see a long aiming line.', error: 0.022, lines: 1, plans: false },
  { id: 'steady', name: 'Steady', blurb: 'Pots the simple ones and leaves you chances.', error: 0.0062, lines: 3, plans: false },
  { id: 'sharp', name: 'Sharp', blurb: 'Plans the next ball. You see the short aiming line you get against people.', error: 0.0022, lines: 6, plans: true },
];

type Random = () => number;
interface Point { x: number; y: number }
interface Line {
  cue: Point;
  /** Where the cue ball should be when they meet. */
  ghost: Point;
  pocket: number;
  /** How far off the aim may be, in radians, and still pot it: bigger is easier. */
  ease: number;
}

const D = R * 2;
/** Where to send a ball for each pocket: the middle of its mouth. */
const MOUTHS: Point[] = POCKETS.map(([x, y]) => ({ x: x < 0 ? 4 : W - 4, y: y === H / 2 ? y : y < 0 ? 4 : H - 4 }));
const mm = (s: Spot): Point => ({ x: s![0] / UNIT, y: s![1] / UNIT });
const spot = (p: Point): [number, number] => [Math.round(p.x * UNIT), Math.round(p.y * UNIT)];

/** Somewhere the cue ball fits, with ball in hand: the middle if it's free. */
function anywhere(balls: Spot[]): Point {
  const middle = { x: W / 2, y: H * 0.6 };
  const tries = [middle, { x: W / 2, y: H - R - 20 }];
  // More spots than fifteen balls can cover.
  for (let y = R + 20; y < H - R; y += D * 2) for (let x = R + 20; x < W - R; x += D * 2) tries.push({ x, y });
  return tries.find((p) => canPlace(balls, spot(p), false)) ?? middle;
}

/** Whether a ball can roll from one place to another without touching the others. */
function clear(from: Point, to: Point, others: Point[]): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const long = Math.hypot(dx, dy);
  if (long < 1) return true;
  return others.every((o) => {
    const along = ((o.x - from.x) * dx + (o.y - from.y) * dy) / long;
    if (along < 0 || along > long + D) return true;
    const t = Math.min(along, long);
    return Math.hypot(from.x + (dx * t) / long - o.x, from.y + (dy * t) / long - o.y) >= D - 0.5;
  });
}

/** Every straight pot there is from here, the easiest first. `cue` null: ball in hand. */
export function lines(balls: Spot[], cue: Point | null, target: Target): Line[] {
  const at = balls.map((b) => (b ? mm(b) : null));
  const out: Line[] = [];
  at.forEach((ball, i) => {
    if (!ball || i === 0 || !allowed(target, i)) return;
    const others = at.filter((b, j): b is Point => !!b && j !== 0 && j !== i);
    MOUTHS.forEach((mouth, pocket) => {
      const far = Math.hypot(mouth.x - ball.x, mouth.y - ball.y);
      if (far < 1) return;
      const ux = (mouth.x - ball.x) / far;
      const uy = (mouth.y - ball.y) / far;
      const isSide = pocket === 2 || pocket === 3;
      // A side pocket is only open to a ball coming at it fairly straight.
      if (isSide && Math.abs(ux) < 0.6) return;
      const ghost = { x: ball.x - ux * D, y: ball.y - uy * D };
      if (ghost.x < R || ghost.x > W - R || ghost.y < R || ghost.y > H - R) return;
      if (!clear(ball, mouth, others)) return;
      const starts = cue ? [cue] : [170, 300, 480].map((d) => ({ x: ghost.x - ux * d, y: ghost.y - uy * d })).filter((p) => canPlace(balls, spot(p), false));
      for (const from of starts) {
        const reach = Math.hypot(ghost.x - from.x, ghost.y - from.y);
        if (reach < 2) continue;
        const cos = ((ghost.x - from.x) * ux + (ghost.y - from.y) * uy) / reach;
        if (cos < 0.2 || !clear(from, ghost, others)) continue;
        const wide = isSide ? 26 * Math.abs(ux) : 32;
        out.push({ cue: from, ghost, pocket, ease: ((wide / far) * D * cos) / reach });
      }
    });
  });
  return out.sort((a, b) => b.ease - a.ease);
}

const chance = (ease: number, error: number): number => Math.min(1, ease / (error * 1.6 + 0.0005));

export function choose(state: State, seat: number, levelId: string, random: Random): Record<string, unknown> {
  const level = LEVELS.find((l) => l.id === levelId) ?? LEVELS[0]!;
  const target = targetOf(state, seat);
  /** Two uniform draws make small errors likelier than big ones. */
  const wobble = (): number => (random() + random() - 1) * 2 * level.error;
  const strike = (from: Point, to: Point, power: number, follow: number, side = 0, off = 0): Move => {
    const angle = Math.atan2(to.y - from.y, to.x - from.x) + off;
    return { type: 'shot', dx: Math.round(Math.cos(angle) * 1e6), dy: Math.round(Math.sin(angle) * 1e6), power: Math.max(1, Math.min(1000, Math.round(power))), side, follow };
  };

  if (state.phase === 'break') {
    const from = { x: CUE_START[0] / UNIT + (random() - 0.5) * 300, y: HEAD + random() * 60 };
    return { ...strike(from, { x: W / 2, y: H * 0.25 }, 900 + random() * 100, 0, 0, wobble() * 0.6), cue: spot(from) };
  }

  const cue = state.ballInHand ? null : mm(state.balls[0]!);
  const withCue = (move: Move, from: Point): Move => (state.ballInHand ? { ...move, cue: spot(from) } : move);
  /** How good things look for whoever shoots after this. */
  const worth = (move: Move): number => {
    const next = rules.apply(state, seat, move as unknown as Record<string, unknown>);
    const end = rules.outcome(next.state);
    if (end) return end.winner === seat ? 1000 : -1000;
    const after = next.state;
    const who = next.again ? seat : 1 - seat;
    const best = lines(after.balls, after.ballInHand ? null : mm(after.balls[0]!), targetOf(after, who))[0]?.ease ?? 0;
    const open = Math.min(1, best / 0.02);
    return next.again ? 100 + 60 * open : after.last!.foul ? -120 : -50 * open;
  };

  let best: { move: Move; score: number; from: Point; to: Point } | null = null;
  const consider = (move: Move, from: Point, to: Point, sure: number): void => {
    const score = worth(move) * (sure + 0.02);
    if (!best || score > best.score) best = { move, score, from, to };
  };
  const found = lines(state.balls, cue, target);
  // The beginner doesn't always see the easiest one.
  const options = level.lines === 1 ? found.slice(0, 3).filter((_, i, all) => i === Math.floor(random() * all.length) || all.length === 1).slice(0, 1) : found.slice(0, level.lines);
  if (!options.length && found.length) options.push(found[0]!);
  for (const line of options) {
    for (const power of level.plans ? [220, 340, 480, 640] : [300, 480]) {
      for (const follow of level.plans ? [-60, 0, 60] : [0]) {
        const move = withCue(strike(line.cue, line.ghost, power, follow), line.cue);
        if (target === 'eight') move.pocket = line.pocket;
        consider(move, line.cue, line.ghost, chance(line.ease, level.error));
      }
    }
  }

  // Nothing to pot: hit one of ours, and leave as little as possible.
  if (!best || (best as { score: number }).score <= 0) {
    const at = cue ?? anywhere(state.balls);
    const aims = state.balls.flatMap((b, i) => (b && i && allowed(target, i) ? [mm(b)] : []));
    const tries = level.plans ? 90 : 36;
    for (let i = 0; i < tries; i++) {
      const ball = aims[i % aims.length]!;
      // Straight at it, or off a cushion by aiming at its reflection.
      const to = i % 3 === 2
        ? [{ x: -ball.x + D, y: ball.y }, { x: 2 * W - ball.x - D, y: ball.y }, { x: ball.x, y: -ball.y + D }, { x: ball.x, y: 2 * H - ball.y - D }][Math.floor(random() * 4)]!
        : { x: ball.x + (random() - 0.5) * D * 1.6, y: ball.y + (random() - 0.5) * D * 1.6 };
      const move = withCue(strike(at, to, 220 + random() * 500, 0), at);
      if (target === 'eight') move.pocket = Math.floor(random() * 6);
      consider(move, at, to, 1);
    }
  }
  const { move, from, to } = best!;
  const played = strike(from, to, move.power * (1 + (random() - 0.5) * level.error * 6), move.follow, 0, wobble());
  return { ...move, dx: played.dx, dy: played.dy, power: played.power } as unknown as Record<string, unknown>;
}
