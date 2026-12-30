import assert from 'node:assert/strict';
import test from 'node:test';

import { begin, settled, type Search } from './daily';
import { deliver, load, outcomeOf, placeOn, save, serverTime } from './scores';

/** A browser and a host, as much of each as scores.ts uses. */
const kept = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  window: {},
});
const refusal = (code: string): Error => Object.assign(new Error(code), { code });
function host(uuid: string | null, submit: () => Promise<void> = async () => undefined, rank: unknown = null): Map<string, string> {
  const platform = new Map<string, string>();
  (window as unknown as { OddsRabbit: unknown }).OddsRabbit = {
    user: uuid && { uuid, username: uuid },
    capabilities: { has: () => true },
    storage: { get: async (k: string) => platform.get(k) ?? null, set: async (k: string, v: string) => void platform.set(k, v) },
    scores: { submit, rank: async () => rank },
  };
  return platform;
}
const done = (day: number): Search => ({ day, crowdAt: 1000, times: [5, 6, 7, 8, 9], wrong: 0, seconds: 35 });

test('a finish whose answer was lost counts as sent when the retry finds it there', async () => {
  let n = 0;
  host('a', async () => { throw refusal(n++ ? 'scores/already-submitted' : 'network'); });
  assert.equal(await deliver(done(1), [0, 1, 1]), 'sent');
  assert.equal(n, 2);
});

test('a refusal stops the retries, and silence leaves it to be sent again', async () => {
  let n = 0;
  host('a', async () => { n++; throw refusal('scores/search-too-fast'); });
  assert.equal(await deliver(done(1), [0, 1, 1]), 'refused');
  assert.equal(n, 1);
  host('a', async () => { n++; throw refusal('network'); });
  assert.equal(await deliver(done(1), [0, 1, 1]), null);
  assert.equal(n, 4);
  assert.deepEqual(['scores/round-closed', 'scores/search-not-started', 'scores/write-failed'].map((c) => outcomeOf(refusal(c))), ['refused', 'refused', null]);
});

test('yesterday’s answer never replaces a search begun since', () => {
  assert.deepEqual(settled(done(1), 1, 'sent'), { ...done(1), sent: true });
  assert.deepEqual(settled(done(1), 1, 'refused'), { ...done(1), refused: true });
  assert.equal(settled(begin(2, 0), 1, 'sent'), null);
  assert.equal(settled(null, 1, 'sent'), null);
});

test('the server’s times are read as UTC, wherever the player is', async () => {
  const zone = process.env.TZ;
  try {
    for (const tz of ['America/New_York', 'Asia/Tokyo']) {
      process.env.TZ = tz;
      assert.equal(serverTime('2026-12-31 11:59:00'), Date.UTC(2026, 11, 31, 11, 59));
      assert.equal(serverTime('2026-12-31T11:59:00Z'), Date.UTC(2026, 11, 31, 11, 59));
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
  host('a', undefined, { rank: 1, total: 2, entry: { score: 0, createdAt: '2026-12-31 11:59:00' } });
  assert.equal((await placeOn(1))?.startedAt, Date.UTC(2026, 11, 31, 11, 59));
});

test('two accounts in one browser keep their own days', async () => {
  kept.clear();
  host('a');
  save('search', done(1));
  save('days', [0, 1]);
  host('b');
  assert.deepEqual(await load(), { search: null, days: [] });
  host('a');
  assert.deepEqual(await load(), { search: done(1), days: [0, 1] });
});

test('a day played signed out goes to the next account to sign in, and only that one', async () => {
  kept.clear();
  host(null);
  save('search', done(1));
  save('days', [1]);
  const platform = host('a');
  platform.set('days', '[0]');
  assert.deepEqual(await load(), { search: done(1), days: [0, 1] });
  // Not written there: a copy that couldn't be read looks the same as none.
  assert.equal(platform.get('days'), '[0]');
  assert.deepEqual(await load(), { search: done(1), days: [0, 1] });
  host('b');
  assert.deepEqual(await load(), { search: null, days: [] });
});

test('an account’s own search of a day comes before one played signed out', async () => {
  kept.clear();
  host(null);
  save('search', done(1));
  host('a').set('search', JSON.stringify(begin(1, 5000)));
  assert.deepEqual((await load()).search, begin(1, 5000));
});
