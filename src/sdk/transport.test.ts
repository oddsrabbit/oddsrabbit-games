import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';

import { OddsRabbitSDK } from './sdk';
import { BridgeTransport } from './transport';

const UUID = '11111111-1111-4111-8111-111111111111';

type Sent = { type: string; correlationId: string };

/** A real transport over a stand-in window, with the clock under the test's control. */
function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let deliver: (event: { data: unknown }) => void = () => undefined;
  const g = globalThis as { window?: unknown };
  const before = g.window;
  g.window = {
    addEventListener: (type: string, fn: typeof deliver) => {
      if (type === 'message') deliver = fn;
    },
  };
  t.after(() => {
    g.window = before;
  });
  const sent: Sent[] = [];
  const parent = { postMessage: (m: Sent) => sent.push(m) } as unknown as Window;
  const transport = new BridgeTransport(parent);
  const answer = (i: number, result: unknown): void =>
    deliver({ data: { type: 'response', correlationId: sent[i]!.correlationId, ok: true, result } });
  return { transport, sent, answer };
}

/** Where a promise stands, without waiting on it. */
function watch(p: Promise<unknown>) {
  const out: { state: string; value?: unknown } = { state: 'pending' };
  p.then(
    (value) => Object.assign(out, { state: 'resolved', value }),
    (value) => Object.assign(out, { state: 'rejected', value })
  );
  return out;
}
const settle = () => new Promise<void>((r) => setImmediate(r));

test('a read nobody answers rejects with bridge/timeout, and a late answer is ignored', async (t) => {
  const { transport, answer } = setup(t);
  const read = watch(transport.request('matches.get', { matchUuid: UUID }));
  t.mock.timers.tick(14_999);
  await settle();
  assert.equal(read.state, 'pending');
  t.mock.timers.tick(1);
  await settle();
  assert.equal(read.state, 'rejected');
  assert.equal((read.value as { code: string }).code, 'bridge/timeout');
  answer(0, 'late');
  await settle();
  assert.equal(read.state, 'rejected');
});

test('an answered read stays answered', async (t) => {
  const { transport, answer } = setup(t);
  const read = watch(transport.request('matches.get', { matchUuid: UUID }));
  answer(0, 'view');
  t.mock.timers.tick(60_000);
  await settle();
  assert.deepEqual(read, { state: 'resolved', value: 'view' });
});

test('saves and verbs that wait on a person never time out', async (t) => {
  const { transport } = setup(t);
  const calls = (['storage.get', 'storage.set', 'actions.requestSignIn', 'chat.sharePicture', 'wallet.spend'] as const)
    .map((type) => watch(transport.request(type, {})));
  t.mock.timers.tick(10 * 60_000);
  await settle();
  assert.deepEqual(calls.map((c) => c.state), calls.map(() => 'pending'));
});

test('a move, create or chat message nobody answers gives up, after the app has had its own 30s', async (t) => {
  const { transport } = setup(t);
  const calls = (['matches.move', 'matches.create', 'matches.chatSend'] as const).map((type) => watch(transport.request(type, {})));
  t.mock.timers.tick(34_999);
  await settle();
  assert.deepEqual(calls.map((c) => c.state), calls.map(() => 'pending'));
  t.mock.timers.tick(1);
  await settle();
  for (const c of calls) assert.equal((c.value as { code: string }).code, 'bridge/timeout');
});

test('waking from sleep gives the answer another chance', async (t) => {
  const { transport, answer } = setup(t);
  const read = watch(transport.request('matches.get', { matchUuid: UUID }));
  // The clock moved on while timers were frozen.
  t.mock.timers.setTime(10 * 60_000);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(read.state, 'pending');
  answer(0, 'view');
  await settle();
  assert.equal(read.state, 'resolved');
});

test('matches.watch keeps polling after a lost answer', async (t) => {
  const { transport, sent } = setup(t);
  const sdk = new OddsRabbitSDK(transport);
  const errors: unknown[] = [];
  const stop = sdk.matches.watch(UUID, () => undefined, { onError: (e) => errors.push(e) });
  assert.equal(sent.length, 1);
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(errors.length, 1);
  t.mock.timers.tick(5_000);
  assert.equal(sent.length, 2);
  stop();
});
