import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { H, R, UNIT, W, simulate, type Spot } from './physics';
import { initial } from './rules';

const only = (cue: [number, number], ...others: [number, [number, number]][]): Spot[] => {
  const balls: Spot[] = Array.from({ length: 16 }, () => null);
  balls[0] = [cue[0] * UNIT, cue[1] * UNIT];
  for (const [i, [x, y]] of others) balls[i] = [x * UNIT, y * UNIT];
  return balls;
};
const straight = { side: 0, follow: 0 };

test('nothing but arithmetic both languages round the same way', () => {
  const code: string = readFileSync('src/physics.ts', 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual([...new Set([...code.matchAll(/Math\.(\w+)/g)].map((m) => m[1]))].sort(), ['floor', 'sqrt']);
  assert.ok(!code.includes('**') && !code.includes('%'));
});

test('a full, center hit stops the cue ball and sends the other one on', () => {
  let half: number[] = [];
  const { first } = simulate(only([495, 1500], [1, [495, 1300]]), { dx: 0, dy: -1, power: 700, ...straight }, {
    step: (time, x, y) => { if (time < 0.3) half = [x[1]!, y[1]!, y[0]!]; },
    knock: () => undefined,
  });
  assert.equal(first, 1);
  assert.ok(Math.abs(half[0]! - 495) < 1 && half[1]! < 700, `object ball at ${half}`);
  assert.ok(Math.abs(half[2]! - 1357) < 90, `cue ball at ${half[2]}`);
});

test('follow runs on and draw comes back', () => {
  const at = (follow: number): number => simulate(only([495, 1500], [1, [495, 1200]]), { dx: 0, dy: -1, power: 420, side: 0, follow }).balls[0]![1];
  assert.ok(at(80) < at(0) && at(0) < at(-80), `${at(80)} ${at(0)} ${at(-80)}`);
});

test('side spin turns the cue ball off a cushion', () => {
  const at = (side: number): number => simulate(only([495, 600]), { dx: 0, dy: -1, power: 420, side, follow: 0 }).balls[0]![0];
  assert.ok(Math.abs(at(0) - 49500) < 2);
  assert.ok((at(80) - 49500) * (at(-80) - 49500) < 0, 'the two sides go opposite ways');
});

test('a ball sent straight at a pocket drops, in every pocket', () => {
  const pockets: [number, number][] = [[0, 0], [W, 0], [0, H / 2], [W, H / 2], [0, H], [W, H]];
  pockets.forEach(([px, py], i): void => {
    const mid = { x: W / 2, y: H / 2 };
    const [ox, oy] = [px + (mid.x - px) * 0.4, py + (mid.y - py) * 0.4];
    const far = Math.hypot(px - ox, py - oy);
    const [ux, uy] = [(px - ox) / far, (py - oy) / far];
    const { potted } = simulate(only([Math.round(ox - ux * 200), Math.round(oy - uy * 200)], [3, [Math.round(ox), Math.round(oy)]]), { dx: Math.round(ux * 1e6), dy: Math.round(uy * 1e6), power: 330, ...straight });
    assert.deepEqual(potted[0], [3, i]);
  });
});

test('every ball ends on the table or in a pocket, apart from the others', () => {
  for (let seed = 1; seed < 60; seed++) {
    const { balls, potted } = simulate(initial(seed).balls, { dx: seed * 9 - 260, dy: -1000, power: 1000, side: 0, follow: 0 });
    assert.equal(balls.filter((b) => !b).length, potted.length);
    balls.forEach((a, i) => balls.forEach((b, j) => {
      if (!a || !b || j <= i) return;
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > (R * 2 - 0.1) * UNIT, `seed ${seed}: ${i} and ${j}`);
    }));
    for (const b of balls) assert.ok(!b || (b[0] > -5 * UNIT && b[0] < (W + 5) * UNIT && b[1] > -5 * UNIT && b[1] < (H + 5) * UNIT));
  }
});
