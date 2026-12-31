import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS, choose } from './bot';
import { play, seeded, winRate } from './levels';
import { H, R, UNIT, W, type Spot } from './physics';
import { initial, rules, type State } from './rules';

test('every game ends, whoever plays', () => {
  for (let i = 0; i < 12; i++) assert.ok(play([['easy', 'steady', 'sharp'][i % 3]!, 'steady'], 300 + i).shots < 300);
});
test('with ball in hand and no pot on, it finds the cue ball a place that’s free', () => {
  const balls: Spot[] = Array.from({ length: 16 }, () => null);
  const put = (ball: number, x: number, y: number): void => { balls[ball] = [Math.round(x * UNIT), Math.round(y * UNIT)]; };
  // Its one ball is shut in on the cushion, and others stand on the first two places it tries.
  put(1, R, H * 0.3);
  put(11, R + 57.5, H * 0.3);
  put(12, R + 5, H * 0.3 + 57.5);
  put(13, R + 5, H * 0.3 - 57.5);
  put(9, W / 2, H * 0.6);
  put(10, W / 2, H - R - 20);
  put(8, 300, 300);
  const state: State = { ...initial(1), balls, phase: 'groups', groups: ['solids', 'stripes'], ballInHand: true };
  for (const { id } of LEVELS) assert.ok(rules.apply(state, 0, choose(state, 0, id, seeded(3))), id);
});
test('each level beats the one below', () => {
  assert.ok(winRate('steady', 'easy', 50, 5) >= 0.68);
  assert.ok(winRate('sharp', 'steady', 50, 9) >= 0.68);
});
