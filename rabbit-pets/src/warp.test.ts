import assert from 'node:assert/strict';
import test from 'node:test';

import { newPet, type PetState } from './sim';
import { CLOVER, WARP } from './tuning';
import { dailyIncome, dropWarp, finishWarp, newWarpKey, startWarp, warpCarrots, warpOf, WARP_REFUSED } from './warp';

const UTC = 'UTC';
const NOON = Date.UTC(2026, 10, 23, 12, 0);
const pet = (): PetState => newPet('warp-pet', 'Pip', 'snow', NOON, UTC);

/** A rabbit a few months in: a long streak, a high bond, three beds and a full yard. */
function veteran(): PetState {
  const s = pet();
  s.gift.streak = 60;
  s.bond = 5000;
  s.upgrades = [...(s.upgrades ?? []), 'plot2', 'plot3'];
  s.yard = { counts: { patch: 6, hive: 3, log: 2 }, sheds: 0, stored: 0, atMs: null };
  return s;
}

test('a new rabbit gets the floor; a veteran gets a third of her typical day', () => {
  assert.equal(warpCarrots(pet()), WARP.floor);
  const v = veteran();
  const day = dailyIncome(v);
  assert.ok(day > 400, `a veteran's day is worth a lot (${day})`);
  assert.equal(warpCarrots(v), Math.round(day / 3));
  assert.ok(day >= (CLOVER.giftMax + 40) * 1, 'her gift at the cap and a day of care count');
});

test('a key is what the wallet accepts', () => {
  const key = newWarpKey('pet/with spaces!', NOON, 'a1b2-c3');
  assert.match(key, /^[A-Za-z0-9._:-]{1,64}$/);
  assert.match(newWarpKey('x'.repeat(200), NOON, 'y'.repeat(200)), /^[A-Za-z0-9._:-]{1,64}$/);
});

test('a warp pays once: start, finish, and a replayed finish pays nothing', () => {
  const v = veteran();
  const before = v.clover;
  const started = startWarp(v, 'warp.k1', NOON);
  assert.equal(started.state.clover, before, 'nothing is paid before the server charges');
  assert.equal(warpOf(started.state).pending?.carrots, started.carrots);

  const done = finishWarp(started.state, 'warp.k1');
  assert.equal(started.state.earned?.warp, undefined, 'the state passed in is left alone');
  assert.equal(done.carrots, started.carrots);
  assert.equal(done.state.clover, before + started.carrots);
  assert.equal(done.state.earned?.warp, started.carrots);
  assert.equal(warpOf(done.state).pending, null);

  const again = finishWarp(done.state, 'warp.k1');
  assert.equal(again.carrots, 0, 'a replay of a paid key pays nothing');
  assert.equal(again.state.clover, done.state.clover);
});

test('the amount is fixed when the purchase starts, not when it lands', () => {
  const s = pet();
  const started = startWarp(s, 'warp.k2', NOON);
  const grown = { ...started.state, yard: { counts: { patch: 6, hive: 3, log: 2 }, sheds: 0, stored: 0, atMs: null } };
  assert.equal(finishWarp(grown, 'warp.k2').carrots, started.carrots);
});

test('one at a time: a second start retries the pending key', () => {
  const first = startWarp(pet(), 'warp.a', NOON);
  const second = startWarp(first.state, 'warp.b', NOON + 1000);
  assert.equal(second.key, 'warp.a');
  assert.equal(second.state, first.state);
});

test("a key this save never started pays nothing (another device's purchase)", () => {
  const s = pet();
  assert.equal(finishWarp(s, 'warp.elsewhere').carrots, 0);
  const started = startWarp(s, 'warp.mine', NOON);
  assert.equal(finishWarp(started.state, 'warp.other').carrots, 0);
});

test('a refused spend is dropped with nothing paid; the next purchase starts fresh', () => {
  const s = pet();
  const started = startWarp(s, 'warp.r', NOON);
  const dropped = dropWarp(started.state, 'warp.r');
  assert.equal(warpOf(dropped).pending, null);
  assert.equal(dropped.clover, s.clover);
  assert.equal(startWarp(dropped, 'warp.next', NOON).key, 'warp.next');
  assert.ok(WARP_REFUSED.has('wallet/insufficient') && WARP_REFUSED.has('wallet/limit'));
  assert.ok(!WARP_REFUSED.has('wallet/failed'), 'a failure keeps the warp to retry');
  for (const code of ['wallet/unauthorized', 'wallet/forbidden', 'wallet/unavailable']) {
    assert.ok(!WARP_REFUSED.has(code), `${code} comes before the key is looked up: an earlier try may have been charged`);
  }
});

test('paid keys are capped, and a malformed save reads as no warps', () => {
  let s = pet();
  for (let i = 0; i < WARP.keepPaid + 5; i++) {
    s = finishWarp(startWarp(s, `warp.${i}`, NOON).state, `warp.${i}`).state;
  }
  assert.equal(warpOf(s).paid.length, WARP.keepPaid);
  assert.equal(warpOf(s).paid.at(-1), `warp.${WARP.keepPaid + 4}`);

  const bad = { ...pet(), warp: { pending: { key: 7, carrots: 'lots' }, paid: 'nope' } } as unknown as PetState;
  assert.deepEqual(warpOf(bad), { pending: null, paid: [] });
});
