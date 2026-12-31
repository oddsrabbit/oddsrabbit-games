// Two levels against each other, for the tests: a level is only worth its name
// if it beats the one below. Not in the bundle.

import { choose } from './bot';
import { rules, type State } from './rules';

/** A repeatable Math.random. */
export const seeded = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

export function play(levels: [string, string], seed: number, onMove?: (state: State, ms: number) => void): { winner: number | null; state: State; shots: number } {
  const random = seeded(seed);
  let state = rules.initial(2, seed);
  let seat = 0;
  for (let shots = 1; ; shots++) {
    const from = performance.now();
    const move = choose(state, seat, levels[seat]!, random);
    onMove?.(state, performance.now() - from);
    const next = rules.apply(state, seat, move);
    state = next.state;
    const end = rules.outcome(state);
    if (end || shots > 400) return { winner: end?.winner ?? null, state, shots };
    if (!next.again) seat = 1 - seat;
  }
}

/** The share of games the first level wins, each going first half the time. */
export function winRate(level: string, against: string, games: number, seed: number): number {
  let won = 0;
  for (let i = 0; i < games; i++) {
    const first = i % 2 === 0;
    const { winner } = play(first ? [level, against] : [against, level], seed + i * 7);
    if (winner === (first ? 0 : 1)) won++;
  }
  return won / games;
}
