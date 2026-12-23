import assert from 'node:assert/strict';
import test from 'node:test';

import { points } from './levels';

test('Steady beats Easy, whoever starts', () => {
  const won = points('steady', 'easy', 10, 7);
  assert.ok(won >= 7.5, `won ${won} of 10`);
});
