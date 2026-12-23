// One level against another, for the tests: a level is only worth its name if it
// beats the one below. Not in the bundle.

import { choose } from './bot';
import { landing, rules } from './rules';

/** A repeatable Math.random. */
export const seeded = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

/** Points `strong` takes over this many games, starting every other one. */
export function points(strong: string, weak: string, games: number, seed: number): number {
  const random = seeded(seed);
  let total = 0;
  for (let i = 0; i < games; i++) {
    const seat = i % 2;
    let state = rules.initial(2);
    for (let turn = 0; ; turn = 1 - turn) {
      const move = choose(state, turn, turn === seat ? strong : weak, random);
      if (landing(state.board, move.col) === -1) throw new Error(`${strong} v ${weak}: full column`);
      state = rules.apply(state, turn, move).state;
      const end = rules.outcome(state);
      if (!end) continue;
      total += end.winner === null ? 0.5 : end.winner === seat ? 1 : 0;
      break;
    }
  }
  return total;
}
