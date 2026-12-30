import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  CROWDS, MAX_TIME, MIN_TIME, begin, dayAt, dealDay, foundOne, formatScore, formatTime, further, isDone, nearMe, nextDayAt, parseSearch, periodOf, placed,
  scoreFor, shareText, streakOf, timeOf, timeSoFar,
} from './daily';
import { CHEER_MS, RUN_ON_MS, keyOf } from './rules';

test('everyone gets the same five crowds, and tomorrow’s are different', () => {
  const print = (day: number): string => createHash('sha256').update(JSON.stringify(dealDay(day).map((r) => [r.name, r.crowd]))).digest('hex').slice(0, 16);
  assert.equal(print(3), print(3));
  assert.notEqual(print(3), print(4));
  // If this fails, the change deals every live day again. Ship it only before launch, or from a new EPOCH day on.
  assert.equal(print(0), '85e38bd74ba22f1f');
});

test('a day spreads its rabbits over the screen, top to bottom', () => {
  for (let day = 0; day < 400; day++) {
    const thirds = dealDay(day).map((r) => {
      const rows = Math.max(...r.crowd.map((c) => c.row)) - 1;
      return Math.floor(((r.target.row - 1) / rows) * 3);
    });
    for (const third of [0, 1, 2]) {
      const n = thirds.filter((x) => x === third).length;
      assert.ok(n >= 1 && n <= 2, `day ${day}: ${thirds.join()}`);
    }
  }
});

test('a day has five crowds, each with one answer, the last all rabbits', () => {
  for (let day = 0; day < 400; day++) {
    const rounds = dealDay(day);
    assert.equal(rounds.length, 5);
    for (const r of rounds) assert.equal(r.crowd.filter((c) => keyOf(c.looks) === keyOf(r.target.looks)).length, 1);
    assert.ok(rounds[4]!.crowd.every((c) => c.looks.kind === 'rabbit'));
    for (let i = 1; i < 5; i++) assert.notEqual(rounds[i]!.name, rounds[i - 1]!.name);
  }
});

test('days turn over at midnight UTC', () => {
  assert.equal(dayAt(Date.parse('2026-12-30T00:00:00Z')), 0);
  assert.equal(dayAt(Date.parse('2026-12-30T23:59:59Z')), 0);
  assert.equal(dayAt(Date.parse('2027-01-01T00:00:00Z')), 2);
  assert.equal(nextDayAt(0), Date.parse('2026-12-31T00:00:00Z'));
  assert.deepEqual([periodOf(1), periodOf(2)], ['2026-12', '2027-01']);
});

test('a faster time always scores at least as much, and the time reads back', () => {
  for (let tenths = MIN_TIME * 10; tenths < MAX_TIME * 10; tenths++) {
    const t = tenths / 10;
    assert.ok(scoreFor(t) >= scoreFor(t + 0.1));
    // To the tenth up to a minute and a half, where the race is.
    if (t <= 90) assert.equal(timeOf(scoreFor(t)), t);
    else assert.ok(Math.abs(timeOf(scoreFor(t)) - t) <= 0.7, `${t} read back as ${timeOf(scoreFor(t))}`);
  }
  assert.equal(scoreFor(60), 5000);
  assert.equal(scoreFor(9999), scoreFor(MAX_TIME));
  // The range in AppScoreBounds.php.
  assert.equal(scoreFor(MIN_TIME), 9231);
});

test('the clock runs on real time, stands still for the cheer, and counts wrong taps', () => {
  let s = begin(0, 1_000_000 - RUN_ON_MS);
  assert.equal(timeSoFar(s, 1_004_000), 4);
  // Closed for a minute: the clock went on.
  assert.equal(timeSoFar(s, 1_064_000), 64);
  s = foundOne({ ...s, wrong: 2 }, 1_010_000);
  assert.equal(timeSoFar(s, 1_010_000 + CHEER_MS), 16);
  let now = 1_010_000;
  for (let i = 1; i < CROWDS.length; i++) {
    assert.equal(isDone(s), false);
    now += CHEER_MS + 5_000;
    s = foundOne(s, now);
  }
  assert.equal(s.seconds, 36);
  assert.deepEqual(s.times, [10, 5, 5, 5, 5]);
  assert.equal(timeSoFar(s, now + 99_000), 36);
});

test('saves are read back, damaged ones dropped, and the one that got further wins', () => {
  const s = foundOne(begin(3, 500), 9_500 + RUN_ON_MS);
  assert.deepEqual(parseSearch(JSON.parse(JSON.stringify(s))), s);
  for (const bad of [null, 'x', {}, { ...s, day: 1.5 }, { ...s, times: ['3'] }, { ...s, times: [1, 1, 1, 1, 1] }, { ...s, wrong: -1 }]) assert.equal(parseSearch(bad), null);
  const start = begin(3, 500);
  assert.equal(further(start, s), s);
  assert.equal(further(null, s), s);
  assert.equal(further(begin(3, 900), start), start);
  assert.equal(further(begin(4, 1), s)!.day, 4);
});

test('streaks, times and sharing', () => {
  assert.equal(streakOf([1, 2, 3], 3), 3);
  assert.equal(streakOf([1, 2, 3], 4), 3);
  assert.equal(streakOf([1, 2, 3], 5), 0);
  assert.deepEqual([formatTime(41.2), formatTime(59.96), formatTime(64.2), formatTime(125)], ['41.2s', '1:00.0', '1:04.2', '2:05.0']);
  assert.equal(formatScore(0), 'Still searching');
  assert.equal(shareText({ day: 6, crowdAt: 0, times: [3, 8, 14, 40, 4], wrong: 0, seconds: 69 }, 3), 'Find the Rabbit #7: 1:09.0\n🐰 🟩🟨🟧🟥🟩\n🔥 3 days in a row');
});

test('the finish screen shows the leaders and whoever is around you', () => {
  const field = (n: number, me: number) => placed(Array.from({ length: n }, (_, i) => ({ name: `p${i + 1}`, avatar: null, score: 9000 - i * 100, me: i + 1 === me })));
  const shown = (n: number, me: number): string => nearMe(field(n, me)).map((r) => (r ? r.place : '…')).join(' ');
  assert.equal(shown(3, 2), '1 2 3');
  assert.equal(shown(30, 1), '1 2 3 4 5');
  assert.equal(shown(30, 5), '1 2 3 4 5');
  assert.equal(shown(30, 6), '1 2 … 5 6 7');
  assert.equal(shown(30, 30), '1 2 … 28 29 30');
  assert.equal(shown(30, 0), '1 2 3 4 5');
  // Unfinished days hold no place, and a tie shares one.
  assert.deepEqual(placed([{ name: 'a', avatar: null, score: 0, me: false }, { name: 'b', avatar: null, score: 50, me: false }, { name: 'c', avatar: null, score: 50, me: true }, { name: 'd', avatar: null, score: 40, me: false }]).map((r) => r.place), [1, 1, 3]);
});
