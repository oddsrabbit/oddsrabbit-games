import assert from 'node:assert/strict';
import test from 'node:test';

import { choose, randomFleet } from './bot';
import { averageShots, seeded } from './levels';
import { FLEET, cellsOf, inside, overlapping, rules, type Boat, type State, type View } from './rules';

const A: Boat[] = [[9, false], [22, true], [32, true], [51, false], [27, true]];
const B: Boat[] = [[18, false], [38, true], [8, true], [60, false], [47, true]];
const hidden = (): State => rules.apply(rules.apply(rules.initial(2), 0, { fleet: A }).state, 1, { fleet: B }).state;
const see = (s: State, seat: number) => rules.view(s, seat) as unknown as View;

test('the second to hide keeps the turn, and the first passes it', () => {
  const one = rules.apply(rules.initial(2), 0, { fleet: A });
  assert.equal(!!one.again, false);
  assert.equal(rules.apply(one.state, 1, { fleet: B }).again, true);
  assert.equal(!!rules.apply(hidden(), 1, { shot: 0 }).again, false);
});

test('a fleet off the map, overlapping, short or malformed is refused', () => {
  const start = rules.initial(2);
  const bad = (fleet: unknown) => assert.throws(() => rules.apply(start, 0, { fleet }));
  bad([[5, false], ...A.slice(1)]);
  bad([[40, true], ...A.slice(1)]);
  bad([[9, false], [9, true], ...A.slice(2)]);
  bad(A.slice(1));
  bad([['9', false], ...A.slice(1)]);
  bad([[9, 0], ...A.slice(1)]);
  bad(undefined);
  assert.throws(() => rules.apply(start, 0, { shot: 3 }));
});

test('a hit names no ship; the last square of one does; shots can’t repeat', () => {
  let s = rules.apply(hidden(), 0, { shot: 60 }).state;
  assert.deepEqual(s.last, { seat: 0, cell: 60, result: 'hit', boat: null });
  assert.throws(() => rules.apply(s, 0, { shot: 60 }));
  assert.throws(() => rules.apply(s, 0, { shot: 64 }));
  s = rules.apply(s, 0, { shot: 61 }).state;
  assert.deepEqual(s.last, { seat: 0, cell: 61, result: 'sunk', boat: 3 });
  assert.deepEqual(see(s, 0).sunk[1], [{ boat: 3, cell: 60, down: false }]);
});

test('a view never holds the other fleet until the game is won', () => {
  let s = hidden();
  const cells = B.flatMap((b, i) => cellsOf(b, FLEET[i]!));
  for (const shot of cells.slice(0, -1)) s = rules.apply(s, 0, { shot }).state;
  assert.equal(see(s, 0).theirs, null);
  assert.deepEqual(see(s, 0).fleet, A);
  // One square short of the last sloop: nothing says there's a ship there.
  assert.deepEqual(see(s, 0).sunk[1]!.map((b) => b.boat), [0, 1, 2, 3]);
  assert.equal(rules.outcome(s), null);
  s = rules.apply(s, 0, { shot: cells.at(-1) }).state;
  assert.deepEqual(rules.outcome(s), { winner: 0 });
  assert.deepEqual(see(s, 1).theirs, A);
});

test('the computer hides legal fleets and can’t be told where yours is', () => {
  const random = seeded(3);
  for (let i = 0; i < 300; i++) {
    const fleet = randomFleet(random);
    assert.ok(fleet.every((b, n) => inside(b, FLEET[n]!)) && !overlapping(fleet).size);
  }
  // The same game with the ships elsewhere: the first shot doesn't change.
  for (const { id } of [{ id: 'easy' }, { id: 'steady' }, { id: 'sharp' }]) {
    const s = hidden();
    const moved = { ...s, fleets: [s.fleets[0]!, A] };
    assert.deepEqual(choose(s, 0, id, seeded(9)), choose(moved, 0, id, seeded(9)));
  }
});

test('each level needs fewer shots than the one below', () => {
  const [easy, steady, sharp] = ['easy', 'steady', 'sharp'].map((l) => averageShots(l, 300, 5)) as [number, number, number];
  console.log(`shots to clear a map: easy ${easy.toFixed(1)}, steady ${steady.toFixed(1)}, sharp ${sharp.toFixed(1)}`);
  assert.ok(easy > steady + 3 && steady > sharp + 2);
});
