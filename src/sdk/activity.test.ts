import assert from 'node:assert/strict';
import test from 'node:test';

import { BridgeRequestSchema } from '../schemas/messages';
import { ACTIVE_INPUTS, ACTIVE_TRIES, watchActivity } from './activity';

function setup(over: { can?: () => boolean; report?: () => Promise<unknown>; now?: () => number } = {}) {
  const handlers: Record<string, (e: Event) => void> = {};
  let reports = 0;
  const target = {
    addEventListener: (type: string, fn: (e: Event) => void) => {
      handlers[type] = fn;
    },
  } as unknown as Window;
  watchActivity(target, over.can ?? (() => true), () => {
    reports += 1;
    return over.report ? over.report() : Promise.resolve();
  }, over.now);
  const press = (n: number, type = 'pointerdown', event: object = {}) => {
    for (let i = 0; i < n; i++) handlers[type]!({ isTrusted: true, ...event } as unknown as Event);
  };
  return { press, reports: () => reports };
}

test('reports once, at the tenth input, taps and keys together', () => {
  const s = setup();
  s.press(ACTIVE_INPUTS - 4);
  s.press(3, 'keydown');
  assert.equal(s.reports(), 0);
  s.press(1);
  assert.equal(s.reports(), 1);
  s.press(50);
  assert.equal(s.reports(), 1);
});

test('scripted events, held keys and a player who cannot earn count for nothing', () => {
  const s = setup();
  s.press(50, 'pointerdown', { isTrusted: false });
  s.press(50, 'keydown', { repeat: true });
  assert.equal(s.reports(), 0);
  const out = setup({ can: () => false });
  out.press(50);
  assert.equal(out.reports(), 0);
});

test('a page left open reports again the next UTC day', () => {
  let now = Date.UTC(2026, 11, 24, 23, 59);
  const s = setup({ now: () => now });
  s.press(ACTIVE_INPUTS);
  now += 120_000;
  s.press(ACTIVE_INPUTS - 1);
  assert.equal(s.reports(), 1);
  s.press(1);
  assert.equal(s.reports(), 2);
});

test('a failed report is tried again after as many inputs more', async () => {
  const s = setup({ report: () => Promise.reject(new Error('offline')) });
  s.press(ACTIVE_INPUTS);
  await new Promise((r) => setTimeout(r, 0));
  s.press(ACTIVE_INPUTS - 1);
  assert.equal(s.reports(), 1);
  s.press(1);
  assert.equal(s.reports(), 2);
});

test('a report that keeps failing stops for the day, and starts again the next', async () => {
  let now = Date.UTC(2026, 11, 24, 12);
  const s = setup({ now: () => now, report: () => Promise.reject(new Error('refused')) });
  for (let i = 0; i < ACTIVE_TRIES + 3; i++) {
    s.press(ACTIVE_INPUTS);
    await new Promise((r) => setTimeout(r, 0));
  }
  assert.equal(s.reports(), ACTIVE_TRIES);
  now += 86_400_000;
  s.press(ACTIVE_INPUTS);
  assert.equal(s.reports(), ACTIVE_TRIES + 1);
});

test('the message carries nothing but its type', () => {
  assert.ok(BridgeRequestSchema.safeParse({ type: 'play.active', correlationId: '11111111-1111-4111-8111-111111111111' }).success);
});
