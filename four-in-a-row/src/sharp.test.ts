import assert from 'node:assert/strict';
import test from 'node:test';

import { points } from './levels';

test('Sharp beats Steady, whoever starts', () => {
  const won = points('sharp', 'steady', 10, 7);
  assert.ok(won >= 7.5, `won ${won} of 10`);
});
