// How many shots a level needs to clear a random map, for the tests: a level
// is only worth its name if it's quicker than the one below. Not in the bundle.

import { choose, randomFleet } from './bot';
import { rules, type State } from './rules';

/** A repeatable Math.random. */
export const seeded = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

export function averageShots(level: string, games: number, seed: number): number {
  const random = seeded(seed);
  let total = 0;
  for (let i = 0; i < games; i++) {
    const fleets = [randomFleet(random), randomFleet(random)];
    let state: State = { ...rules.initial(2), fleets };
    while (!rules.outcome(state)) {
      state = rules.apply(state, 0, choose(state, 0, level, random)).state;
      total++;
    }
  }
  return total / games;
}
