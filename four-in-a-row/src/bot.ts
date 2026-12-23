// The computer opponent: it looks ahead (negamax with alpha-beta) and scores
// what it finds by the lines still open to each side. Levels differ in how far
// it looks and how often it isn't paying attention.

import { COLS, ROWS, type State } from './rules';

const ORDER = [3, 2, 4, 1, 5, 0, 6];
const WIN = 100_000;
/** Positions the best level may look at in one move: well under 0.1 s on a laptop. */
const BUDGET = 60_000;

/** Every line of four, as cells numbered row × 7 + col, and the ones through each cell. */
const LINES: number[][] = [];
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]] as const) {
      const er = r + dr * 3;
      const ec = c + dc * 3;
      if (er < ROWS && ec >= 0 && ec < COLS) LINES.push([0, 1, 2, 3].map((k) => (r + dr * k) * COLS + c + dc * k));
    }
  }
}
const THROUGH = Array.from({ length: ROWS * COLS }, (_, cell) => LINES.filter((l) => l.includes(cell)));
/** What a line is worth with this many of one side's pieces and none of the other's. */
const WORTH = [0, 1, 6, 30, 0];

class Position {
  /** 0 empty, 1 the side `choose` plays for, -1 the other. */
  readonly cells = new Int8Array(ROWS * COLS);
  readonly height = new Int8Array(COLS);
  count = 0;

  constructor({ board }: State, seat: number) {
    board.forEach((row, r) => row.forEach((v, c) => {
      if (v === null) return;
      this.cells[r * COLS + c] = v === seat ? 1 : -1;
      this.height[c] = Math.max(this.height[c]!, r + 1);
      this.count++;
    }));
  }
  open(c: number): boolean { return this.height[c]! < ROWS; }
  drop(c: number, side: number): void { this.cells[this.height[c]!++ * COLS + c] = side; this.count++; }
  lift(c: number): void { this.cells[--this.height[c]! * COLS + c] = 0; this.count--; }
  /** Whether `side` would win by dropping in this column. */
  wins(c: number, side: number): boolean {
    if (!this.open(c)) return false;
    const cell = this.height[c]! * COLS + c;
    // The hottest line in the search, so plain loops.
    next: for (const line of THROUGH[cell]!) {
      for (let i = 0; i < 4; i++) if (line[i] !== cell && this.cells[line[i]!] !== side) continue next;
      return true;
    }
    return false;
  }
  /** Good for side 1 when positive. */
  score(): number {
    let total = 0;
    for (const line of LINES) {
      let mine = 0;
      let theirs = 0;
      for (const k of line) {
        const v = this.cells[k]!;
        if (v === 1) mine++;
        else if (v === -1) theirs++;
      }
      if (!theirs) total += WORTH[mine]!;
      else if (!mine) total -= WORTH[theirs]!;
    }
    return total;
  }
}

/**
 * Each open column's worth for side 1, looking `depth` moves ahead. A column
 * more than `margin` behind the best is only known to be that far behind: enough
 * to never pick it, and far less work. Null when the budget ran out.
 */
function rate(p: Position, depth: number, margin: number, budget: { left: number }, order: number[]): Map<number, number> | null {
  const search = (side: number, d: number, alpha: number, beta: number): number => {
    if (--budget.left < 0) return 0;
    for (const c of ORDER) if (p.wins(c, side)) return WIN + d;
    if (p.count >= ROWS * COLS) return 0;
    if (d === 0) return p.score() * side;
    // Nothing but a block will do when the other side is about to win.
    const threat = ORDER.find((c) => p.wins(c, -side));
    let best = -Infinity;
    for (const c of threat === undefined ? ORDER : [threat]) {
      if (!p.open(c)) continue;
      p.drop(c, side);
      const v = -search(-side, d - 1, -beta, -Math.max(alpha, best));
      p.lift(c);
      if (v > best) best = v;
      if (best >= beta) break;
    }
    return best;
  };
  const out = new Map<number, number>();
  let best = -Infinity;
  for (const c of order) {
    if (!p.open(c)) continue;
    if (p.wins(c, 1)) { out.set(c, WIN * 2); continue; }
    p.drop(c, 1);
    const v = -search(-1, depth - 1, -Infinity, margin - best);
    p.lift(c);
    out.set(c, v);
    best = Math.max(best, v);
    if (budget.left < 0) return null;
  }
  return out;
}

export const LEVELS = [
  { id: 'easy', name: 'Easy', blurb: 'Plays quickly and misses things. Good for a first game.' },
  { id: 'steady', name: 'Steady', blurb: 'Blocks your threes and looks a few moves ahead.' },
  { id: 'sharp', name: 'Sharp', blurb: 'Sets traps two ways at once. Hard to beat.' },
];

export function choose(state: State, seat: number, level: string, random: () => number): { col: number } {
  const p = new Position(state, seat);
  const open = ORDER.filter((c) => p.open(c));
  const win = open.find((c) => p.wins(c, 1));
  if (win !== undefined) return { col: win };
  // Even in a lost position, where the noise below could hide it.
  const block = level === 'easy' ? undefined : open.find((c) => p.wins(c, -1));
  if (block !== undefined) return { col: block };
  if (level === 'easy' && random() < 0.35) return { col: open[Math.floor(random() * open.length)]! };

  // A little noise, so the same opening doesn't always get the same reply.
  const noise = level === 'easy' ? 12 : level === 'steady' ? 8 : 1.5;
  let ratings = rate(p, level === 'easy' ? 2 : 3, noise, { left: Infinity }, ORDER)!;
  if (level === 'sharp') {
    const budget = { left: BUDGET };
    for (let depth = 6; depth <= ROWS * COLS - p.count; depth++) {
      // Best first, so the rest are ruled out sooner.
      const order = [...ratings.keys()].sort((a, b) => ratings.get(b)! - ratings.get(a)!);
      const deeper = rate(p, depth, noise, budget, order);
      if (!deeper) break;
      ratings = deeper;
    }
  }
  let best = open[0]!;
  let top = -Infinity;
  for (const [c, v] of ratings) {
    const score = v + random() * noise;
    if (score > top) { top = score; best = c; }
  }
  return { col: best };
}
