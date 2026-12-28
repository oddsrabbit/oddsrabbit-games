// The computer opponent. It is handed the whole game but only ever reads what
// its own seat may see (`rules.view`), so it can't peek at your fleet.

import { FLEET, SIZE, cellsOf, inside, overlapping, rules, type Boat, type State, type View } from './rules';

export const LEVELS = [
  { id: 'easy', name: 'Easy', blurb: 'Shoots all over the map. Good for a first game.' },
  { id: 'steady', name: 'Steady', blurb: 'Spreads its shots out and finishes what it finds.' },
  { id: 'sharp', name: 'Sharp', blurb: 'Works out where your ships could still be. Hard to beat.' },
];

type Random = () => number;
const pick = <T>(from: T[], random: Random): T => from[Math.floor(random() * from.length)]!;

/** A legal fleet, every boat anywhere it fits. */
export function randomFleet(random: Random): Boat[] {
  for (;;) {
    const fleet = FLEET.map((length): Boat => {
      for (;;) {
        const boat: Boat = [Math.floor(random() * SIZE * SIZE), random() < 0.5];
        if (inside(boat, length)) return boat;
      }
    });
    if (!overlapping(fleet).size) return fleet;
  }
}

const besides = (cell: number): number[] => {
  const x = cell % SIZE;
  return [x > 0 ? cell - 1 : -1, x < SIZE - 1 ? cell + 1 : -1, cell - SIZE, cell + SIZE].filter((c) => c >= 0 && c < SIZE * SIZE);
};

function shoot(view: View, seat: number, level: string, random: Random): number {
  const tried = new Map(view.shots[seat]!);
  const down = view.sunk[1 - seat]!;
  const downCells = new Set(down.flatMap((s) => cellsOf([s.cell, s.down], FLEET[s.boat]!)));
  /** Hits on boats still afloat. */
  const open = new Set([...tried].filter(([c, hit]) => hit && !downCells.has(c)).map(([c]) => c));
  const free = Array.from({ length: SIZE * SIZE }, (_, c) => c).filter((c) => !tried.has(c));

  if (level === 'easy') {
    const near = [...open].flatMap(besides).filter((c) => !tried.has(c));
    return pick(near.length && random() < 0.6 ? near : free, random);
  }
  if (level === 'steady') {
    // Along a line of hits first, then beside one, then every other square.
    const line = [...open].flatMap((c) => besides(c).filter((n) => !tried.has(n) && open.has(2 * c - n) && besides(c).includes(2 * c - n)));
    const near = [...open].flatMap(besides).filter((c) => !tried.has(c));
    const spread = free.filter((c) => (Math.floor(c / SIZE) + c) % 2 === 0);
    return pick([line, near, spread].find((l) => l.length) ?? free, random);
  }
  // Every place each boat still afloat could be. Ones that explain open hits count for far more.
  const score = new Array<number>(SIZE * SIZE).fill(0);
  FLEET.forEach((length, i) => {
    if (down.some((s) => s.boat === i)) return;
    for (let cell = 0; cell < SIZE * SIZE; cell++) for (const way of [false, true]) {
      const boat: Boat = [cell, way];
      if (!inside(boat, length)) continue;
      const cells = cellsOf(boat, length);
      if (cells.some((c) => tried.has(c) && !open.has(c))) continue;
      const explains = cells.filter((c) => open.has(c)).length;
      for (const c of cells) if (!tried.has(c)) score[c]! += 40 ** explains;
    }
  });
  const best = Math.max(...free.map((c) => score[c]!));
  return pick(free.filter((c) => score[c] === best), random);
}

export function choose(state: State, seat: number, level: string, random: Random): Record<string, unknown> {
  if (!state.fleets[seat]) return { fleet: randomFleet(random) };
  return { shot: shoot(rules.view(state, seat) as unknown as View, seat, level, random) };
}
