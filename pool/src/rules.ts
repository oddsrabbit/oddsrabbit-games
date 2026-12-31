// Casual 8-ball, for the board's own checks and games against the computer. The
// server has the last word in a game between people: PoolRules.php (game id
// `pool-8`) in the web repo. Change both together; dev/fixtures.mjs writes the
// shots its tests replay.
//
// You keep shooting until you miss. Only the 8 needs a called pocket.

import type { GameRules } from '../../src/match/types';
import { H, PHYSICS, POCKETS, R, UNIT, W, simulate, type Shot, type Spot } from './physics';

/** The cue ball starts behind this line on the break, and the rack's front ball stands on the spot. */
export const HEAD = H * 0.75;
export const FOOT = H * 0.25;
export const CUE_START: [number, number] = [(W / 2) * UNIT, HEAD * UNIT];
/** Shots in a row without a pot before it's a draw. */
export const DRY = 40;

export type Group = 'solids' | 'stripes';
export type Foul = 'scratch' | 'nothing' | 'wrong' | 'rail';
export interface Move extends Shot {
  type: 'shot';
  /** Where the cue ball was put, with ball in hand. */
  cue?: [number, number];
  /** The pocket called for the 8. */
  pocket?: number;
}
export interface Last {
  seat: number;
  potted: number[];
  foul: Foul | null;
  /** Balls down in the visit so far. */
  visit: number;
  /** The game ended on the 8. */
  eight: 'won' | 'early' | 'pocket' | 'foul' | null;
}
export interface State {
  physics: number;
  /** 0 is the cue ball: null when it's off the table and has to be placed. */
  balls: Spot[];
  phase: 'break' | 'open' | 'groups';
  groups: (Group | null)[];
  ballInHand: boolean;
  dry: number;
  shots: number[];
  made: number[];
  last: Last | null;
  /** The latest visit from its first layout, so a player can watch what they missed. */
  replay: { seat: number; breaking: boolean; balls: Spot[]; shots: Move[] } | null;
}
export type Target = 'any' | 'eight' | Group;

export const groupOf = (ball: number): Group | null => (ball === 0 || ball === 8 ? null : ball < 8 ? 'solids' : 'stripes');
export const left = (balls: Spot[], group: Group): number[] => balls.flatMap((b, i) => (b && groupOf(i) === group ? [i] : []));

/** What a seat has to hit first. */
export function targetOf(state: Pick<State, 'balls' | 'phase' | 'groups'>, seat: number): Target {
  const group = state.phase === 'groups' ? state.groups[seat]! : null;
  if (group) return left(state.balls, group).length ? group : 'eight';
  return left(state.balls, 'solids').length + left(state.balls, 'stripes').length ? 'any' : 'eight';
}
export const allowed = (target: Target, ball: number): boolean =>
  target === 'any' ? ball !== 8 : target === 'eight' ? ball === 8 : groupOf(ball) === target;

const whole = (n: unknown, low: number, high: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= low && n <= high;

/** Whether the cue ball may go here, in hundredths. */
export function canPlace(balls: Spot[], [x, y]: [number, number], breaking: boolean): boolean {
  if (x < R * UNIT || x > (W - R) * UNIT || y < (breaking ? HEAD : R) * UNIT || y > (H - R) * UNIT) return false;
  const apart = R * 2 * UNIT;
  return balls.every((b, i) => !b || i === 0 || (b[0] - x) * (b[0] - x) + (b[1] - y) * (b[1] - y) >= apart * apart);
}

/** Checks a move and keeps only what it needs. */
function read(state: State, seat: number, raw: Record<string, unknown>): Move {
  const { dx, dy, power, side, follow, cue, pocket } = raw;
  if (raw.type !== 'shot' || !whole(dx, -1000000, 1000000) || !whole(dy, -1000000, 1000000) || (dx === 0 && dy === 0)) throw new Error('Aim first.');
  if (!whole(power, 1, 1000)) throw new Error('A shot needs some power.');
  if (!whole(side, -100, 100) || !whole(follow, -100, 100) || side * side + follow * follow > 10000) throw new Error('That’s off the edge of the cue ball.');
  const move: Move = { type: 'shot', dx, dy, power, side, follow };
  if (cue !== undefined && cue !== null) {
    if (!state.ballInHand) throw new Error('The cue ball stays where it is.');
    if (!Array.isArray(cue) || cue.length !== 2 || !whole(cue[0], 0, W * UNIT) || !whole(cue[1], 0, H * UNIT)) throw new Error('The cue ball doesn’t fit there.');
    const spot: [number, number] = [cue[0], cue[1]];
    if (!canPlace(state.balls, spot, state.phase === 'break')) throw new Error('The cue ball doesn’t fit there.');
    move.cue = spot;
  } else if (!state.balls[0]) throw new Error('Put the cue ball on the table first.');
  if (targetOf(state, seat) === 'eight') {
    if (!whole(pocket, 0, POCKETS.length - 1)) throw new Error('Pick a pocket for the 8.');
    move.pocket = pocket;
  }
  return move;
}

/** The 8 comes back on its spot, or as near above it as there's room. */
function spotEight(balls: Spot[]): void {
  const apart = R * 2 * UNIT;
  for (let y = FOOT * UNIT; y >= R * UNIT; y -= 50) {
    const x = (W / 2) * UNIT;
    if (balls.every((b) => !b || (b[0] - x) * (b[0] - x) + (b[1] - y) * (b[1] - y) >= apart * apart)) {
      balls[8] = [x, y];
      return;
    }
  }
  balls[8] = [(W / 2) * UNIT, R * UNIT];
}

export const placed = (balls: Spot[], move: Move): Spot[] => (move.cue ? balls.map((b, i) => (i === 0 ? move.cue! : b)) : balls);

/** The balls after a shot, for showing a visit again. `breaking`: the 8 comes back. */
export function settle(balls: Spot[], move: Move, breaking: boolean): Spot[] {
  const after = simulate(placed(balls, move), move).balls;
  if (breaking && !after[8]) spotEight(after);
  return after;
}

export function initial(seed: number): State {
  // mulberry32
  let a = seed >>> 0;
  const random = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shuffled = <T>(list: T[]): T[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  // The 8 in the middle, one of each kind in the back corners, the rest anywhere.
  const solids = shuffled([1, 2, 3, 4, 5, 6, 7]);
  const stripes = shuffled([9, 10, 11, 12, 13, 14, 15]);
  const corners = shuffled([solids.pop()!, stripes.pop()!]);
  const rest = shuffled([...solids, ...stripes]);
  const order: number[] = [];
  for (let i = 0; i < 15; i++) order.push(i === 4 ? 8 : i === 10 ? corners[0]! : i === 14 ? corners[1]! : rest.pop()!);

  const balls: Spot[] = Array.from({ length: 16 }, () => null);
  balls[0] = [...CUE_START];
  let n = 0;
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++) {
      // Tiny random gaps, or every break would be the same and there'd be one perfect one.
      const jitter = (): number => Math.floor(random() * 25) - 12;
      balls[order[n++]!] = [(W / 2) * UNIT + (2 * k - row) * 2866 + jitter(), FOOT * UNIT - row * 4965 + jitter()];
    }
  }
  return {
    physics: PHYSICS, balls, phase: 'break', groups: [null, null], ballInHand: true, dry: 0,
    shots: [0, 0], made: [0, 0], last: null, replay: null,
  };
}

export const rules: GameRules<State> = {
  initial: (_seats, seed = 1) => initial(seed),

  apply(state, seat, raw) {
    const move = read(state, seat, raw);
    const breaking = state.phase === 'break';
    const target = targetOf(state, seat);
    const { balls, first, rail, potted } = simulate(placed(state.balls, move), move);
    const down = potted.map(([ball]) => ball);
    const objects = down.filter((b) => b !== 0 && b !== 8);

    let foul: Foul | null = null;
    if (down.includes(0)) foul = 'scratch';
    else if (first === 0) foul = 'nothing';
    else if (!breaking && !allowed(target, first)) foul = 'wrong';
    else if (!rail && !down.length) foul = 'rail';

    let eight: Last['eight'] = null;
    if (down.includes(8)) {
      if (breaking) spotEight(balls);
      else if (target !== 'eight') eight = 'early';
      else if (foul) eight = 'foul';
      else eight = potted.find(([ball]) => ball === 8)![1] === move.pocket ? 'won' : 'pocket';
    }

    let { phase, groups } = state;
    const made = objects.filter((b) => target === 'any' || groupOf(b) === target);
    if (breaking) phase = 'open';
    else if (phase === 'open' && !foul && objects.length) {
      const kinds = new Set(objects.map(groupOf));
      if (kinds.size === 1) {
        const mine = groupOf(objects[0]!)!;
        const theirs: Group = mine === 'solids' ? 'stripes' : 'solids';
        phase = 'groups';
        groups = seat === 0 ? [mine, theirs] : [theirs, mine];
      }
    }
    const again = !eight && !foul && made.length > 0;
    // On turn again after their own shot: they kept the table.
    const visit = state.last?.seat === seat ? state.replay : null;
    const legal = foul ? 0 : made.length;
    const add = (list: number[], n: number): number[] => list.map((v, i) => (i === seat ? v + n : v));
    return {
      state: {
        physics: state.physics,
        balls,
        phase,
        groups,
        ballInHand: foul !== null,
        dry: objects.length ? 0 : state.dry + 1,
        shots: add(state.shots, 1),
        made: add(state.made, legal),
        last: { seat, potted: down, foul, visit: (visit ? state.last!.visit : 0) + legal, eight },
        replay: visit
          ? { ...visit, shots: [...visit.shots, move] }
          : { seat, breaking, balls: state.balls, shots: [move] },
      },
      again,
    };
  },

  outcome({ last, dry }) {
    if (last?.eight) return { winner: last.eight === 'won' ? last.seat : 1 - last.seat };
    return dry >= DRY ? { winner: null } : null;
  },

  // Nothing on a pool table is hidden.
  view: (state) => ({ ...state }),
  recap: ({ last }) => (last ? { visit: last.visit, foul: last.foul, eight: last.eight } : null),
};
