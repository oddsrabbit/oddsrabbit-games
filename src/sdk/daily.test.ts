import assert from 'node:assert/strict';
import test from 'node:test';

import type { BridgeInit } from '../schemas/messages';
import { OddsRabbitSDK, dailyRoundKeyAt } from './sdk';
import type { BridgeTransport, InitHandler } from './transport';

const DAY = 24 * 60 * 60 * 1000;

/** A host that answers only `time.now`, with a server clock `skewMs` off this process. */
function hostWithClock(skewMs: number, capabilities: string[] = ['time.now']) {
  let initHandler: InitHandler | null = null;
  const transport = {
    request: (type: string) =>
      type === 'time.now'
        ? Promise.resolve({ serverTime: new Date(Date.now() + skewMs).toISOString() })
        : Promise.reject({ code: 'bridge/unknown-type', message: type }),
    onInit: (handler: InitHandler) => {
      initHandler = handler;
      return () => undefined;
    },
    onLifecycle: () => () => undefined,
  };
  const sdk = new OddsRabbitSDK(transport as unknown as BridgeTransport);
  initHandler!({
    type: 'init',
    user: null,
    sessionToken: null,
    expiresAt: null,
    capabilities,
  } as unknown as BridgeInit);
  return sdk;
}

test('dailyRoundKeyAt names the UTC day, zero-padded', () => {
  assert.equal(dailyRoundKeyAt(Date.UTC(2026, 11, 3, 12)), 'day-2026-12-03');
  assert.equal(dailyRoundKeyAt(Date.UTC(2027, 0, 1, 0, 0, 0)), 'day-2027-01-01');
  // The last millisecond of a day is still that day.
  assert.equal(dailyRoundKeyAt(Date.UTC(2026, 11, 31, 23, 59, 59, 999)), 'day-2026-12-31');
  assert.equal(dailyRoundKeyAt(Date.UTC(2028, 1, 29, 6)), 'day-2028-02-29');
});

test('dailyRoundKeyAt refuses a time that is not one', () => {
  assert.throws(() => dailyRoundKeyAt(Number.NaN), TypeError);
});

test('time.dailyRoundKey follows the server clock, not the device', async () => {
  // The server is two days ahead of this process.
  const sdk = hostWithClock(2 * DAY);
  assert.equal(await sdk.time.dailyRoundKey(), dailyRoundKeyAt(Date.now() + 2 * DAY));
  assert.equal(await sdk.time.dailyRoundKey(1), dailyRoundKeyAt(Date.now() + DAY));
});

test('time.dailyRoundKey falls back to the device clock on a host without time.now', async () => {
  const sdk = hostWithClock(5 * DAY, []);
  assert.equal(await sdk.time.dailyRoundKey(), dailyRoundKeyAt(Date.now()));
});

test('time.dailyRoundKey takes only a whole number of days back', async () => {
  const sdk = hostWithClock(0);
  for (const bad of [-1, 0.5, Number.NaN]) {
    await assert.rejects(sdk.time.dailyRoundKey(bad), TypeError);
  }
});
