import assert from 'node:assert/strict';
import test from 'node:test';

import { hit, poseOf, running } from './motion';
import { SIZE, WORLD, clueFor, deal, keyOf, plan, whyNot, type Looks } from './rules';

const seeded = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const each = (run: (round: ReturnType<typeof deal>, number: number) => void): void => {
  const random = seeded(8);
  for (let number = 1; number <= 40; number++) for (let i = 0; i < 40; i++) run(deal(number, random), number);
};

test('only one animal ever matches the card', () => {
  each((round) => {
    const key = keyOf(round.target.looks);
    assert.equal(round.crowd.filter((c) => keyOf(c.looks) === key).length, 1);
  });
});

test('the clue alone is enough: no other rabbit fits its words', () => {
  each((round) => {
    const clue = clueFor(round.target.looks);
    const fits = round.crowd.filter((c) => c.looks.kind === 'rabbit' && c.looks.wear && clueFor(c.looks) === clue);
    assert.equal(fits.length, 1);
  });
});

test('the rabbit is always on screen, and a tap on them finds them, whatever everyone is doing', () => {
  each((round) => {
    for (let t = 0; t < 14; t += 0.7) {
      const p = poseOf(round, round.target, t);
      assert.ok(p.x > SIZE.w / 2 && p.x < WORLD.w - SIZE.w / 2, `x ${p.x}`);
      assert.equal(hit(round, t, p.x, p.y - SIZE.h * 0.42), round.target);
      assert.equal(hit(round, t, round.target.x, round.target.y - SIZE.h * 0.42, true), round.target);
    }
  });
});

test('there are always lookalikes: rabbits or others wrong in one way only', () => {
  each((round, number) => {
    const t = round.target.looks;
    const wrongWays = (l: Looks): number => Number(l.kind !== t.kind) + Number(l.kind === 'rabbit' && l.ears !== t.ears) + Number(l.wear !== t.wear) + Number(l.pattern !== t.pattern);
    assert.ok(round.crowd.filter((c) => wrongWays(c.looks) === 1).length >= Math.min(plan(number).twins, 2));
  });
});

test('later rounds are never easier: bigger crowds, more lookalikes', () => {
  for (let n = 1; n < 60; n++) {
    const [a, b] = [plan(n), plan(n + 1)];
    assert.ok(b.gap <= a.gap && b.twins >= a.twins);
  }
  const onScreen = (n: number): number => deal(n, seeded(2)).crowd.length;
  assert.ok(onScreen(1) >= 28 && onScreen(1) <= 50, `round 1 has ${onScreen(1)}`);
  assert.ok(onScreen(15) >= 75, `round 15 has ${onScreen(15)}`);
});

test('a wrong tap says what was wrong', () => {
  const t: Looks = { kind: 'rabbit', ears: 'one', wear: 'bow', pattern: 'striped' };
  assert.equal(whyNot({ ...t, kind: 'cat' }, t), 'Not a rabbit');
  assert.equal(whyNot({ ...t, wear: null }, t), 'No bow');
  assert.equal(whyNot({ ...t, pattern: 'black' }, t), 'Not striped');
  assert.equal(whyNot({ ...t, ears: 'up' }, t), 'Wrong ears');
});

test('nobody is ever cut off, whatever they are doing', () => {
  each((round) => {
    for (const c of round.crowd) for (let t = 0; t < 14; t += 0.35) {
      const p = poseOf(round, c, t);
      const half = 28 * p.sx + Math.abs(Math.sin(p.lean)) * SIZE.h * 0.7;
      assert.ok(p.x - half >= 0 && p.x + half <= WORLD.w, `sides: ${p.x} ± ${half}`);
      assert.ok(p.y - SIZE.h * p.sy >= 0 && p.y <= WORLD.h, `top and bottom: ${p.y}`);
    }
  });
});

test('nobody moves fast: the quickest anyone goes is a slow hop', () => {
  let fastest = 0;
  each((round) => {
    for (const c of round.crowd) for (let t = 0; t < 9; t += 0.1) {
      fastest = Math.max(fastest, Math.abs(poseOf(round, c, t + 0.1).x - poseOf(round, c, t).x) / 0.1);
    }
  });
  // World units a second, on a crowd 393 wide.
  assert.ok(fastest < 100, `${fastest.toFixed(0)} a second`);
});

test('trading places loses nobody and leaves everyone in a place of their own', () => {
  const round = deal(13, seeded(5));
  for (let t = 0; t < 96; t += 4.8) for (const row of new Set(round.crowd.map((c) => c.row))) {
    // Between trades: rows start a third of a turn apart.
    const at = t + 0.1 + ((3 - (row % 3)) % 3) * 1.6;
    const xs = round.crowd.filter((c) => c.row === row).map((c) => Math.round(poseOf(round, c, at).x));
    assert.deepEqual([...xs].sort((a, b) => a - b), round.crowd.filter((c) => c.row === row).map((c) => Math.round(c.x)).sort((a, b) => a - b));
  }
});

test('running off ends out of sight, and running on ends in place', () => {
  each((round) => {
    for (const c of round.crowd) for (const away of [true, false]) {
      const p = poseOf(round, c, 0);
      running(p, c, 1, 40, away);
      assert.ok(p.x < -40 - SIZE.w / 2 || p.x > WORLD.w + 40 + SIZE.w / 2);
      const still = poseOf(round, c, 0);
      running(still, c, 0, 40, away);
      assert.deepEqual(still, poseOf(round, c, 0));
    }
  });
});
