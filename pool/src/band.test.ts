import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scatter } from './band';
import { seeded } from './levels';

test('the banner’s balls are whole, apart, and clear of the buttons, wherever they land', () => {
  const random = seeded(4);
  for (const width of [320, 375, 430, 640]) for (const count of [2, 3, 5]) for (let i = 0; i < 300; i++) {
    const balls = scatter(count, width, random);
    assert.equal(balls.length, count, `${balls.length} of ${count} on ${width}`);
    assert.equal(new Set(balls.map((b) => b.ball)).size, count);
    balls.forEach(({ x, y }, n) => {
      assert.ok(x > 22 && x < width - 22 && y > 156 && y < 238, `${x} ${y}`);
      assert.ok(y > 206 || (x > 82 && x < width - 120), `under a button: ${x} ${y}`);
      for (const other of balls.slice(n + 1)) assert.ok(Math.hypot(other.x - x, other.y - y) > 50);
    });
  }
  assert.ok(scatter(16, 320, random).length < 16, 'too many to fit: fewer, not forever');
});
