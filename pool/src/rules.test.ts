import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UNIT, type Spot } from './physics';
import { DRY, initial, rules, settle, targetOf, type State } from './rules';

/** A table with only these balls on it, seat 0 on solids. */
function table(balls: Record<number, [number, number]>, over: Partial<State> = {}): State {
  const spots: Spot[] = Array.from({ length: 16 }, (_, i) => (balls[i] ? [balls[i]![0] * UNIT, balls[i]![1] * UNIT] : null));
  return { ...initial(1), balls: spots, phase: 'groups', groups: ['solids', 'stripes'], ballInHand: false, ...over };
}
const shot = (dx: number, dy: number, power = 330, more: object = {}) => ({ type: 'shot', dx, dy, power, side: 0, follow: 0, ...more });
/** The cue ball under a ball just below the middle of the top left pocket's line. */
const pot = (ball: number, others: Record<number, [number, number]> = {}): Record<number, [number, number]> => ({ 0: [400, 400], [ball]: [200, 200], ...others });
const AT_CORNER = shot(-1, -1);

test('the rack is whole, legal and different every time', () => {
  for (let seed = 1; seed < 40; seed++) {
    const { balls } = initial(seed);
    assert.equal(balls.filter(Boolean).length, 16);
    balls.forEach((a, i) => balls.forEach((b, j) => { if (j > i) assert.ok(Math.hypot(a![0] - b![0], a![1] - b![1]) >= 5700, `${seed}: ${i} ${j}`); }));
  }
  assert.notDeepEqual(initial(1).balls, initial(2).balls);
  assert.deepEqual(initial(3), initial(3));
});

test('potting your own keeps the turn, a miss passes it', () => {
  const made = rules.apply(table(pot(3, { 5: [800, 1500], 9: [600, 1700] })), 0, AT_CORNER);
  assert.equal(made.again, true);
  assert.deepEqual([made.state.last!.potted, made.state.last!.foul, made.state.last!.visit], [[3], null, 1]);
  const missed = rules.apply(table(pot(3, { 5: [800, 1500] })), 0, shot(-1, -1.2 * 0 - 2, 330));
  assert.equal(missed.again, false);
});

test('an open table gives the first pot its group, and both kinds at once leave it open', () => {
  const open = { phase: 'open' as const, groups: [null, null] };
  assert.deepEqual(rules.apply(table(pot(11, { 3: [800, 1500] }), open), 0, AT_CORNER).state.groups, ['stripes', 'solids']);
  assert.deepEqual(rules.apply(table(pot(11, { 3: [800, 1500] }), open), 1, AT_CORNER).state.groups, ['solids', 'stripes']);
});

test('fouls: nothing, the wrong ball, no cushion and the cue ball', () => {
  const foul = (state: State, move: object) => rules.apply(state, 0, move as Record<string, unknown>).state;
  const all = { 3: [200, 200] as [number, number], 9: [700, 400] as [number, number], 0: [400, 400] as [number, number] };
  assert.equal(foul(table(all), shot(0, 1, 60)).last!.foul, 'nothing');
  assert.equal(foul(table(all), shot(1, 0)).last!.foul, 'wrong');
  assert.equal(foul(table({ 0: [400, 900], 3: [400, 800] }), shot(0, -1, 60)).last!.foul, 'rail');
  const scratched = foul(table({ 0: [200, 200], 3: [800, 1500], 9: [700, 1700] }), AT_CORNER);
  assert.equal(scratched.last!.foul, 'scratch');
  assert.equal(scratched.ballInHand, true);
  assert.equal(scratched.balls[0], null);
  assert.throws(() => rules.apply(scratched, 1, shot(0, 1)), /Put the cue ball/);
  assert.throws(() => rules.apply(scratched, 1, shot(0, 1, 300, { cue: [80000, 150000] })), /doesn’t fit/);
  assert.ok(rules.apply(scratched, 1, shot(0, 1, 300, { cue: [40000, 90000] })));
});

test('the 8: won in the called pocket, lost early, elsewhere or on a foul', () => {
  const ends = (state: State, move: object) => { const s = rules.apply(state, 0, move as Record<string, unknown>).state; return [s.last!.eight, rules.outcome(s)?.winner]; };
  const last = table(pot(8, { 9: [800, 1500] }));
  assert.equal(targetOf(last, 0), 'eight');
  assert.throws(() => rules.apply(last, 0, AT_CORNER), /Pick a pocket/);
  assert.deepEqual(ends(last, { ...AT_CORNER, pocket: 0 }), ['won', 0]);
  assert.deepEqual(ends(last, { ...AT_CORNER, pocket: 3 }), ['pocket', 1]);
  assert.deepEqual(ends(table(pot(8, { 3: [800, 1500] })), AT_CORNER), ['early', 1]);
});

test('bad shots are refused', () => {
  const state = table(pot(3));
  for (const move of [shot(0, 0), shot(0.5, 1), shot(1, 1, 0), shot(1, 1, 1001), shot(1, 1, 300, { side: 80, follow: 80 }), shot(1, 1, 300, { cue: [40000, 90000] }), { type: 'pass' }]) {
    assert.throws(() => rules.apply(state, 0, move as Record<string, unknown>));
  }
  assert.throws(() => rules.apply(initial(1), 0, shot(0, -1, 900, { cue: [49500, 100000] })), /doesn’t fit/, 'the break is from behind the line');
});

test('forty shots without a pot is a draw', () => {
  let state = table({ 0: [400, 900], 3: [600, 1500] }, { dry: DRY - 1 });
  state = rules.apply(state, 0, shot(1, 0, 100)).state;
  assert.deepEqual(rules.outcome(state), { winner: null });
});

test('a visit can be shown again from where it began', () => {
  let state = table(pot(3, { 5: [800, 1500], 9: [600, 1700] }));
  const from = state.balls;
  state = rules.apply(state, 0, AT_CORNER).state;
  state = rules.apply(state, 0, shot(1, 3, 500)).state;
  assert.deepEqual(state.replay!.balls, from);
  assert.equal(state.replay!.shots.length, 2);
  let balls = state.replay!.balls;
  for (const move of state.replay!.shots) balls = settle(balls, move, false);
  assert.deepEqual(balls, state.balls);
});
