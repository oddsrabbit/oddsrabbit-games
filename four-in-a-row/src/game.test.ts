import assert from 'node:assert/strict';
import test from 'node:test';

import { LEVELS, choose } from './bot';
import { seeded } from './levels';
import { landing, rules, winningLine, type State } from './rules';

const play = (cols: number[]): State =>
  cols.reduce((s, col, i) => rules.apply(s, i % 2, { col }).state, rules.initial(2));

test('pieces stack from the bottom and a full column is refused', () => {
  const s = play([3, 3, 3, 3, 3, 3]);
  assert.equal(s.board[0]![3], 0);
  assert.equal(s.board[1]![3], 1);
  assert.equal(landing(s.board, 3), -1);
  assert.throws(() => rules.apply(s, 0, { col: 3 }), /full/);
  assert.throws(() => rules.apply(s, 0, { col: 7 }), /range/);
  assert.throws(() => rules.apply(s, 0, { col: '3' }), /col/);
});

test('four wins across, up and on both slants', () => {
  for (const cols of [
    [0, 0, 1, 1, 2, 2, 3],
    [0, 1, 0, 1, 0, 1, 0],
    [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3],
    [6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3],
  ]) {
    const s = play(cols);
    assert.deepEqual(rules.outcome(s), { winner: 0 }, cols.join());
    assert.equal(winningLine(s)!.length, 4);
    assert.equal(rules.outcome(play(cols.slice(0, -1))), null);
  }
});

test('every level takes a win, and Steady and Sharp block one', () => {
  for (const { id } of LEVELS) assert.equal(choose(play([0, 6, 1, 6, 2, 5]), 0, id, seeded(1)).col, 3, id);
  for (const id of ['steady', 'sharp']) assert.equal(choose(play([0, 6, 1, 6, 2]), 1, id, seeded(1)).col, 3, id);
});

test('Steady and Sharp block even when they are losing anyway', () => {
  const s = play([0, 3, 6, 2, 3, 2, 6, 2]);
  for (const id of ['steady', 'sharp']) for (let seed = 1; seed <= 20; seed++) assert.equal(choose(s, 0, id, seeded(seed)).col, 2, id);
});

test('Steady sees an open three coming', () => {
  // Two together on an open bottom row: unanswered, they become a three with both ends free.
  assert.ok([1, 4, 5].includes(choose(play([3, 3, 2]), 1, 'steady', seeded(2)).col));
});
