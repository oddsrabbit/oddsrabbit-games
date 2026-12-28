// The rules, for the board's own checks and games against the computer. The
// server has the last word in a game between people: SeaBattleRules.php (game
// id `sea-battle`) in the web repo. Change both together.
//
// Seat 0 hides a fleet, then seat 1 hides theirs and keeps the turn to take
// the first shot, so nobody waits a day just to be told the other is ready.
// After that it's one shot each, hit or miss.

import type { GameRules } from '../../src/match/types';

export const SIZE = 8;
/** Boat lengths. A boat is known by its place in this list. */
export const FLEET = [4, 3, 3, 2, 2];

/** Its first square (row × 8 + column) and whether it points down rather than right. */
export type Boat = [cell: number, down: boolean];
export type Result = 'miss' | 'hit' | 'sunk';
export interface Last {
  seat: number;
  cell: number;
  result: Result;
  /** Which boat went down. Only when one did: a hit doesn't say what it hit. */
  boat: number | null;
}
export interface State {
  fleets: (Boat[] | null)[];
  /** Squares each seat has shot at, in order. */
  shots: number[][];
  last: Last | null;
}

/** What one seat may see: the server's viewFor sends the same. */
export interface View {
  hidden: boolean[];
  /** Their own boats. */
  fleet: Boat[] | null;
  /** The other fleet, once the game has been won. */
  theirs: Boat[] | null;
  /** By seat: the squares shot at, and whether each hit. */
  shots: [cell: number, hit: boolean][][];
  /** By owner: boats that are down, by their place in FLEET. */
  sunk: { boat: number; cell: number; down: boolean }[][];
  last: Last | null;
}

export const cellsOf = ([cell, down]: Boat, length: number): number[] =>
  Array.from({ length }, (_, i) => cell + i * (down ? SIZE : 1));

export const inside = ([cell, down]: Boat, length: number): boolean =>
  cell >= 0 && cell < SIZE * SIZE && (down ? Math.floor(cell / SIZE) : cell % SIZE) + length <= SIZE;

/** Boats sharing a square with another, by their place in FLEET. */
export function overlapping(fleet: Boat[]): Set<number> {
  const at = new Map<number, number>();
  const out = new Set<number>();
  fleet.forEach((boat, i) => cellsOf(boat, FLEET[i]!).forEach((c) => {
    const other = at.get(c);
    if (other !== undefined) out.add(i).add(other);
    at.set(c, i);
  }));
  return out;
}

function readFleet(raw: unknown): Boat[] {
  if (!Array.isArray(raw) || raw.length !== FLEET.length) throw new Error('Hide all five boats.');
  const fleet = raw.map((b: unknown, i): Boat => {
    if (!Array.isArray(b) || b.length !== 2 || !Number.isInteger(b[0]) || typeof b[1] !== 'boolean') throw new Error('A boat is [square, down].');
    const boat: Boat = [b[0] as number, b[1]];
    if (!inside(boat, FLEET[i]!)) throw new Error('A boat is off the map.');
    return boat;
  });
  if (overlapping(fleet).size) throw new Error('Boats can’t overlap.');
  return fleet;
}

/** The boats of a fleet that shots have found every square of. */
const sunkBy = (fleet: Boat[] | null, shots: number[]): number[] =>
  (fleet ?? []).flatMap((boat, i) => (cellsOf(boat, FLEET[i]!).every((c) => shots.includes(c)) ? [i] : []));

export const rules: GameRules<State> = {
  initial: () => ({ fleets: [null, null], shots: [[], []], last: null }),
  apply(state, seat, move) {
    const other = 1 - seat;
    if (!state.fleets[seat]) {
      const fleets = [...state.fleets];
      fleets[seat] = readFleet(move.fleet);
      return { state: { ...state, fleets }, again: !!fleets[other] };
    }
    const cell = move.shot;
    if (typeof cell !== 'number' || !Number.isInteger(cell) || cell < 0 || cell >= SIZE * SIZE) throw new Error('A shot is a square on the map.');
    if (state.shots[seat]!.includes(cell)) throw new Error('You’ve already tried that square.');
    const theirs = state.fleets[other]!;
    const shots = state.shots.map((s, i) => (i === seat ? [...s, cell] : s));
    const boat = theirs.findIndex((b, i) => cellsOf(b, FLEET[i]!).includes(cell));
    const down = boat !== -1 && sunkBy(theirs, shots[seat]!).includes(boat);
    return { state: { ...state, shots, last: { seat, cell, result: boat === -1 ? 'miss' : down ? 'sunk' : 'hit', boat: down ? boat : null } } };
  },
  outcome({ fleets, shots, last }) {
    if (!last || last.result !== 'sunk') return null;
    return sunkBy(fleets[1 - last.seat]!, shots[last.seat]!).length === FLEET.length ? { winner: last.seat } : null;
  },
  view(state, seat): Record<string, unknown> {
    const { fleets, shots, last } = state;
    const view: View = {
      hidden: fleets.map((f) => !!f),
      fleet: fleets[seat] ?? null,
      theirs: rules.outcome(state) ? fleets[1 - seat] ?? null : null,
      shots: shots.map((s, i) => {
        const boats = new Set((fleets[1 - i] ?? []).flatMap((b, n) => cellsOf(b, FLEET[n]!)));
        return s.map((c) => [c, boats.has(c)]);
      }),
      sunk: fleets.map((f, i) => sunkBy(f, shots[1 - i]!).map((boat) => ({ boat, cell: f![boat]![0], down: f![boat]![1] }))),
      last,
    };
    return view as unknown as Record<string, unknown>;
  },
  recap: ({ last }) => (last ? { result: last.result, boat: last.boat } : null),
};
