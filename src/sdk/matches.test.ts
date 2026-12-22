import assert from 'node:assert/strict';
import test from 'node:test';

import type { BridgeError, BridgeInit, MatchView } from '../schemas/messages';
import { MATCH_ERROR_CODES, OddsRabbitSDK } from './sdk';
import type { BridgeTransport, InitHandler, LifecycleHandler } from './transport';

const UUID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

/**
 * A transport with no window behind it: `request` is answered by the test,
 * `init` is delivered by calling the captured handler, lifecycle events are
 * fired by hand. Cast to the class type because the SDK only ever calls these
 * three methods on it.
 */
function fakeTransport(
  answer: (type: string, payload: unknown) => Promise<unknown>
) {
  const calls: Array<{ type: string; payload: unknown }> = [];
  let initHandler: InitHandler | null = null;
  const lifecycle = new Map<string, Set<LifecycleHandler>>();
  const transport = {
    request: (type: string, payload?: unknown) => {
      calls.push({ type, payload });
      return answer(type, payload);
    },
    onInit: (handler: InitHandler) => {
      initHandler = handler;
      return () => undefined;
    },
    onLifecycle: (event: string, handler: LifecycleHandler) => {
      let set = lifecycle.get(event);
      if (!set) lifecycle.set(event, (set = new Set()));
      set.add(handler);
      return () => set!.delete(handler);
    },
  };
  return {
    transport: transport as unknown as BridgeTransport,
    calls,
    init: (over: Partial<BridgeInit> = {}) =>
      initHandler!({
        type: 'init',
        user: { uuid: UUID, username: 'me', avatar: null, createdAt: null, supporter: false },
        sessionToken: 'jwt',
        expiresAt: null,
        capabilities: ['matches.get', 'matches.list', 'matches.move'],
        ...over,
      }),
    fire: (event: string) => {
      for (const handler of lifecycle.get(event) ?? []) handler();
    },
  };
}

function reject(code: string): Promise<never> {
  return Promise.reject({ code, message: code } satisfies BridgeError);
}

function wireView(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    matchUuid: UUID,
    game: 'connect4',
    status: 'active',
    version: 1,
    maxPlayers: 2,
    players: [
      { seat: 0, uuid: UUID, username: 'me', status: 'joined', isSelf: true },
      { seat: 1, uuid: OTHER, username: 'them', status: 'joined' },
    ],
    turnSeat: 0,
    mySeat: 0,
    isMyTurn: true,
    updatedAt: '2026-09-06T10:00:00Z',
    view: { board: [] },
    ...over,
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('list resolves [] without a round trip when signed out', async () => {
  const t = fakeTransport(() => Promise.resolve([wireView()]));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ user: null, sessionToken: null });
  assert.deepEqual(await sdk.matches.list(), []);
  assert.equal(t.calls.length, 0);
});

test('list parses per match: one broken match drops itself, not the list', async () => {
  const t = fakeTransport(() =>
    Promise.resolve([
      wireView(),
      wireView({ matchUuid: 'garbage' }),
      wireView({ matchUuid: OTHER, status: 'lobby', turnSeat: null }),
    ])
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const rows = await sdk.matches.list({ status: 'all' });
  assert.deepEqual(
    rows.map((r) => r.matchUuid),
    [UUID, OTHER]
  );
  assert.deepEqual(t.calls[0], { type: 'matches.list', payload: { status: 'all' } });
});

test('list degrades to [] on a host without the verb and retires the capability', async () => {
  const t = fakeTransport(() => reject('bridge/unknown-action'));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  assert.equal(sdk.capabilities.has('matches.list'), true);
  assert.deepEqual(await sdk.matches.list(), []);
  assert.equal(sdk.capabilities.has('matches.list'), false);
});

test('get rejects on a malformed view rather than resolving something partial', async () => {
  const t = fakeTransport(() => Promise.resolve({ matchUuid: UUID }));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  await assert.rejects(sdk.matches.get({ matchUuid: UUID }), /malformed match view/);
});

test('a rejected move is a per-call outcome and does not retire the verb', async () => {
  const t = fakeTransport(() => reject(MATCH_ERROR_CODES.illegalMove));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  await assert.rejects(
    sdk.matches.move({ matchUuid: UUID, version: 1, move: { col: 9 } }),
    (error: BridgeError) => error.code === 'match/illegal-move'
  );
  assert.equal(sdk.capabilities.has('matches.move'), true, 'still supported');
});

test('watch fires on version change only, and stops itself on a finished match', async () => {
  const versions = [1, 1, 2, 2];
  let served = 0;
  const t = fakeTransport(() => {
    const version = versions[served] ?? 3;
    served += 1;
    return Promise.resolve(
      wireView(
        version === 3
          ? { version, status: 'finished', turnSeat: null, winnerSeat: 1, isMyTurn: false }
          : { version }
      )
    );
  });
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();

  const seen: MatchView[] = [];
  const stop = sdk.matches.watch(UUID, (view) => seen.push(view), { intervalMs: 1000 });
  await tick();
  assert.deepEqual(seen.map((v) => v.version), [1], 'first poll always fires');

  // Drive the remaining polls by hand rather than waiting on real timers: the
  // interval floor is 1 s, and a suite that sleeps is a suite nobody runs.
  // Pausing clears the pending timer; resuming polls immediately.
  for (let i = 0; i < 4; i += 1) {
    t.fire('pause');
    t.fire('resume');
    await tick();
  }
  assert.deepEqual(seen.map((v) => v.version), [1, 2, 3]);
  assert.equal(seen.at(-1)!.status, 'finished');

  const before = t.calls.length;
  t.fire('pause');
  t.fire('resume');
  await tick();
  assert.equal(t.calls.length, before, 'no polls after the terminal view');
  stop();
});

test('watch keeps polling through a transient error and stops on an unsupported host', async () => {
  let n = 0;
  const t = fakeTransport(() => {
    n += 1;
    if (n === 1) return reject('network/offline');
    if (n === 2) return Promise.resolve(wireView({ version: 7 }));
    return reject('bridge/unsupported-request');
  });
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();

  const errors: unknown[] = [];
  const seen: number[] = [];
  sdk.matches.watch(UUID, (view) => seen.push(view.version), {
    intervalMs: 1000,
    onError: (error) => errors.push(error),
  });
  await tick();
  assert.equal(errors.length, 1, 'transient error reported');

  t.fire('pause');
  t.fire('resume');
  await tick();
  assert.deepEqual(seen, [7], 'still polling after the error');

  t.fire('pause');
  t.fire('resume');
  await tick();
  assert.equal(sdk.capabilities.has('matches.get'), false);

  const before = t.calls.length;
  t.fire('pause');
  t.fire('resume');
  await tick();
  assert.equal(t.calls.length, before, 'stopped after unsupported');
});

test('stop() prevents any further onChange, even for a poll already in flight', async () => {
  let resolveGet: ((v: unknown) => void) | null = null;
  const t = fakeTransport(
    () => new Promise((resolve) => { resolveGet = resolve; })
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const seen: MatchView[] = [];
  const stop = sdk.matches.watch(UUID, (view) => seen.push(view));
  stop();
  resolveGet!(wireView());
  await tick();
  assert.equal(seen.length, 0);
});

test('invitable passes limit and offset through, so a caller can page past 200', async () => {
  const page = (offset: number) =>
    Array.from({ length: offset === 0 ? 2 : 1 }, (_unused, i) => ({
      uuid: `3333333${offset}-3333-4333-8333-33333333333${i}`,
      username: `p${offset}${i}`,
      avatar: null,
      relation: 'mutual',
    }));
  const t = fakeTransport((_type, payload) =>
    Promise.resolve(page((payload as { offset?: number }).offset ?? 0))
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();

  const first = await sdk.matches.invitable({ limit: 2, offset: 0 });
  const second = await sdk.matches.invitable({ limit: 2, offset: 2 });

  assert.equal(first.length, 2);
  assert.equal(second.length, 1);
  assert.notEqual(first[0]?.uuid, second[0]?.uuid);
  assert.deepEqual(
    t.calls.map((c) => c.payload),
    [
      { limit: 2, offset: 0 },
      { limit: 2, offset: 2 },
    ]
  );
});

test('invitable resolves [] without a round trip when signed out', async () => {
  const t = fakeTransport(() => Promise.resolve([]));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ user: null, sessionToken: null });
  assert.deepEqual(await sdk.matches.invitable({ limit: 200 }), []);
  assert.equal(t.calls.length, 0);
});

test('searchPlayers sends a trimmed query and parses rows, dropping a bad one', async () => {
  const t = fakeTransport(() =>
    Promise.resolve([
      { uuid: OTHER, username: 'rabbit', avatar: null, relation: 'none' },
      { uuid: 'not-a-uuid', username: 'broken' },
    ])
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.searchPlayers'] });
  const rows = await sdk.matches.searchPlayers({ query: '  rab ', limit: 10 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.relation, 'none');
  assert.deepEqual(t.calls, [{ type: 'matches.searchPlayers', payload: { query: 'rab', limit: 10 } }]);
});

test('searchPlayers resolves [] without a round trip for a short query or when signed out', async () => {
  const t = fakeTransport(() => Promise.resolve([]));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  assert.deepEqual(await sdk.matches.searchPlayers({ query: 'r' }), []);
  assert.deepEqual(await sdk.matches.searchPlayers({ query: '   ' }), []);
  assert.equal(t.calls.length, 0);

  const signedOut = fakeTransport(() => Promise.resolve([]));
  const sdk2 = new OddsRabbitSDK(signedOut.transport);
  signedOut.init({ user: null, sessionToken: null });
  assert.deepEqual(await sdk2.matches.searchPlayers({ query: 'rabbit' }), []);
  assert.equal(signedOut.calls.length, 0);
});

test('nudge sends the uuid and resolves the parsed timestamp', async () => {
  const t = fakeTransport(() => Promise.resolve({ nudgedAt: '2026-09-26T10:00:00Z' }));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.nudge'] });
  assert.deepEqual(await sdk.matches.nudge({ matchUuid: UUID }), { nudgedAt: '2026-09-26T10:00:00Z' });
  assert.deepEqual(t.calls[0], { type: 'matches.nudge', payload: { matchUuid: UUID } });
});

test('nudge rejects on a malformed result', async () => {
  const t = fakeTransport(() => Promise.resolve({ ok: true }));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  await assert.rejects(sdk.matches.nudge({ matchUuid: UUID }), /malformed result/);
});

test('match/too-soon is a per-call outcome and retires neither verb', async () => {
  const t = fakeTransport(() =>
    Promise.reject({ code: MATCH_ERROR_CODES.tooSoon, message: 'You can nudge again in 5 hours.' })
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.nudge', 'matches.claim'] });
  await assert.rejects(
    sdk.matches.nudge({ matchUuid: UUID }),
    (error: BridgeError) => error.code === 'match/too-soon' && /5 hours/.test(error.message)
  );
  await assert.rejects(
    sdk.matches.claim({ matchUuid: UUID }),
    (error: BridgeError) => error.code === 'match/too-soon'
  );
  assert.equal(sdk.capabilities.has('matches.nudge'), true);
  assert.equal(sdk.capabilities.has('matches.claim'), true);
});

test('claim resolves the resulting view, finished with turnStartedAt cleared', async () => {
  const t = fakeTransport(() =>
    Promise.resolve(
      wireView({
        version: 12,
        status: 'finished',
        turnSeat: null,
        turnStartedAt: null,
        winnerSeat: 0,
        isMyTurn: false,
      })
    )
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.claim'] });
  const view = await sdk.matches.claim({ matchUuid: UUID });
  assert.equal(view.status, 'finished');
  assert.equal(view.winnerSeat, 0);
  assert.equal(view.turnStartedAt, null);
  assert.deepEqual(t.calls[0], { type: 'matches.claim', payload: { matchUuid: UUID } });
});

test('claim and nudge on a host without them retire only themselves', async () => {
  const t = fakeTransport(() => reject('bridge/unknown-type'));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.nudge', 'matches.claim'] });
  await assert.rejects(sdk.matches.claim({ matchUuid: UUID }));
  await assert.rejects(sdk.matches.nudge({ matchUuid: UUID }));
  assert.equal(sdk.capabilities.has('matches.claim'), false);
  assert.equal(sdk.capabilities.has('matches.nudge'), false);
  assert.equal(sdk.capabilities.has('matches.get'), true);
});

test('list rows keep the last move, recap and matchmaking flag', async () => {
  const t = fakeTransport(() =>
    Promise.resolve([
      wireView({
        lastMove: { ply: 3, seat: 1, move: { type: 'place' }, scoreDelta: 22 },
        recap: { lastWords: [{ word: 'QUIZ', score: 22 }] },
        matchmaking: true,
      }),
    ])
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const [row] = await sdk.matches.list({ status: 'all' });
  assert.equal(row!.lastMove?.scoreDelta, 22);
  assert.deepEqual(row!.recap, { lastWords: [{ word: 'QUIZ', score: 22 }] });
  assert.equal(row!.matchmaking, true);
});

test('check sends the words and resolves the invalid ones', async () => {
  const t = fakeTransport(() => Promise.resolve({ invalid: ['QZX'] }));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.check'] });
  assert.deepEqual(await sdk.matches.check({ matchUuid: UUID, words: ['QZX', 'CAT'] }), { invalid: ['QZX'] });
  assert.deepEqual(t.calls[0], { type: 'matches.check', payload: { matchUuid: UUID, words: ['QZX', 'CAT'] } });
});

test('check rejects on a malformed result', async () => {
  const t = fakeTransport(() => Promise.resolve({ ok: true }));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  await assert.rejects(sdk.matches.check({ matchUuid: UUID, words: ['CAT'] }), /malformed result/);
});

test('match/unsupported is about the game, not the host', async () => {
  const t = fakeTransport(() => reject(MATCH_ERROR_CODES.unsupported));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.check'] });
  await assert.rejects(
    sdk.matches.check({ matchUuid: UUID, words: ['CAT'] }),
    (error: BridgeError) => error.code === 'match/unsupported'
  );
  assert.equal(sdk.capabilities.has('matches.check'), true);
});

test('quick sends the game and resolves the view, a public lobby included', async () => {
  const t = fakeTransport(() =>
    Promise.resolve(
      wireView({ status: 'lobby', turnSeat: null, isMyTurn: false, matchmaking: true, view: {} })
    )
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.quick'] });
  const view = await sdk.matches.quick({ game: 'tiles' });
  assert.equal(view.status, 'lobby');
  assert.equal(view.matchmaking, true);
  assert.equal(view.joinCode, null);
  assert.deepEqual(t.calls[0], { type: 'matches.quick', payload: { game: 'tiles' } });
});

test('check and quick on a host without them retire only themselves', async () => {
  const t = fakeTransport(() => reject('bridge/unknown-type'));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.check', 'matches.quick'] });
  await assert.rejects(sdk.matches.check({ matchUuid: UUID, words: ['CAT'] }));
  await assert.rejects(sdk.matches.quick({ game: 'tiles' }));
  assert.equal(sdk.capabilities.has('matches.check'), false);
  assert.equal(sdk.capabilities.has('matches.quick'), false);
  assert.equal(sdk.capabilities.has('matches.get'), true);
});

const MESSAGE_UUID = '33333333-3333-4333-8333-333333333333';

function wireMessage(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    messageUuid: MESSAGE_UUID,
    seat: 1,
    uuid: OTHER,
    username: 'them',
    kind: 'text',
    text: 'nice move',
    sentAt: '2026-09-30T10:00:00Z',
    ...over,
  };
}

test('chat sends the page request and resolves the messages', async () => {
  const t = fakeTransport(() =>
    Promise.resolve({ conversationUuid: OTHER, messages: [wireMessage()], unread: 0, hasMore: true })
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.chat'] });
  const page = await sdk.matches.chat({ matchUuid: UUID, limit: 30, markSeen: true });
  assert.equal(page.messages.length, 1);
  assert.equal(page.messages[0]!.text, 'nice move');
  assert.equal(page.messages[0]!.isSelf, false);
  assert.equal(page.messages[0]!.nonce, null);
  assert.equal(page.hasMore, true);
  assert.deepEqual(t.calls[0], {
    type: 'matches.chat',
    payload: { matchUuid: UUID, limit: 30, markSeen: true },
  });
});

test('one malformed chat message drops itself, not the page', async () => {
  const t = fakeTransport(() =>
    Promise.resolve({
      conversationUuid: null,
      messages: [wireMessage(), wireMessage({ username: '' }), wireMessage({ kind: 'sticker', text: '' })],
    })
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const page = await sdk.matches.chat({ matchUuid: UUID });
  assert.equal(page.messages.length, 2);
  assert.equal(page.messages[1]!.kind, 'other', 'an unknown kind is read as other');
  assert.equal(page.unread, 0);
});

test('chat rejects on a malformed page', async () => {
  const t = fakeTransport(() => Promise.resolve({ ok: true }));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  await assert.rejects(sdk.matches.chat({ matchUuid: UUID }), /malformed page/);
});

test('chatSend resolves the stored message with its nonce', async () => {
  const t = fakeTransport(() =>
    Promise.resolve(wireMessage({ seat: 0, uuid: UUID, username: 'me', isSelf: true, text: 'gg', nonce: 'abcdefgh' }))
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.chat', 'matches.chatSend'] });
  const sent = await sdk.matches.chatSend({ matchUuid: UUID, text: 'gg', nonce: 'abcdefgh' });
  assert.equal(sent.isSelf, true);
  assert.equal(sent.nonce, 'abcdefgh');
  assert.deepEqual(t.calls[0], {
    type: 'matches.chatSend',
    payload: { matchUuid: UUID, text: 'gg', nonce: 'abcdefgh' },
  });
});

test('a refused chat message does not retire the verb', async () => {
  const t = fakeTransport(() => reject(MATCH_ERROR_CODES.chatRefused));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.chatSend'] });
  await assert.rejects(
    sdk.matches.chatSend({ matchUuid: UUID, text: 'hi' }),
    (error: BridgeError) => error.code === 'match/chat-refused'
  );
  assert.equal(sdk.capabilities.has('matches.chatSend'), true);
});

const NEXT = '33333333-3333-4333-8333-333333333333';

function finishedView(over: Record<string, unknown> = {}): Record<string, unknown> {
  return wireView({ status: 'finished', turnSeat: null, winnerSeat: 0, isMyTurn: false, ...over });
}

const ASKED = { mine: true, theirs: false, nextMatchUuid: null, series: { wins: 2, losses: 1, draws: 0 } };

test('rematch sends the uuid and want, and resolves both views', async () => {
  const t = fakeTransport((type) =>
    type === 'matches.rematch'
      ? Promise.resolve({
          match: finishedView({ version: 9, rematch: { ...ASKED, mine: false, nextMatchUuid: NEXT } }),
          next: wireView({ matchUuid: NEXT, version: 1 }),
        })
      : reject('bridge/unknown-type')
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.rematch'] });
  const result = await sdk.matches.rematch({ matchUuid: UUID, want: true });
  assert.deepEqual(t.calls.at(-1), { type: 'matches.rematch', payload: { matchUuid: UUID, want: true } });
  assert.equal(result.match.rematch?.nextMatchUuid, NEXT);
  assert.deepEqual(result.match.rematch?.series, { wins: 2, losses: 1, draws: 0 });
  assert.equal(result.next?.matchUuid, NEXT);
});

test('rematch: the first yes answers with no next match', async () => {
  const t = fakeTransport(() => Promise.resolve({ match: finishedView({ rematch: ASKED }), next: null }));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.rematch'] });
  const result = await sdk.matches.rematch({ matchUuid: UUID });
  assert.equal(result.next, null);
  assert.equal(result.match.rematch?.mine, true);
});

test('rematch rejects on a malformed result', async () => {
  const t = fakeTransport(() => Promise.resolve({ next: null }));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init({ capabilities: ['matches.get', 'matches.rematch'] });
  await assert.rejects(sdk.matches.rematch({ matchUuid: UUID }), /malformed/);
});

test('a view keeps rematch, defaults it to null, and drops a malformed one to null', async () => {
  const answers = [
    finishedView({ rematch: ASKED }),
    finishedView(),
    finishedView({ rematch: { mine: 'yes' } }),
  ];
  const t = fakeTransport(() => Promise.resolve(answers.shift()));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  assert.deepEqual((await sdk.matches.get({ matchUuid: UUID })).rematch, ASKED);
  assert.equal((await sdk.matches.get({ matchUuid: UUID })).rematch, null, 'older server');
  assert.equal((await sdk.matches.get({ matchUuid: UUID })).rematch, null, 'malformed is display data, not a broken view');
});

test('watch with followRematch keeps polling a finished match until the rematch is decided', async () => {
  const answers = [
    finishedView({ version: 5, rematch: ASKED }),
    finishedView({ version: 5, rematch: ASKED }),
    finishedView({ version: 6, rematch: { ...ASKED, mine: false, nextMatchUuid: NEXT } }),
  ];
  const t = fakeTransport(() => Promise.resolve(answers.shift() ?? finishedView({ version: 7 })));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const seen: MatchView[] = [];
  const stop = sdk.matches.watch(UUID, (view) => seen.push(view), { followRematch: true });
  await tick();
  for (let i = 0; i < 3; i += 1) {
    t.fire('pause');
    t.fire('resume');
    await tick();
  }
  assert.deepEqual(seen.map((v) => v.version), [5, 6], 'the answer arrives on the open card');
  assert.equal(seen.at(-1)!.rematch?.nextMatchUuid, NEXT);
  assert.equal(t.calls.length, 3, 'and the watch lets go once it is decided');
  stop();
});

test('watch without followRematch still stops on the finished view', async () => {
  const t = fakeTransport(() => Promise.resolve(finishedView({ rematch: ASKED })));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const stop = sdk.matches.watch(UUID, () => undefined);
  await tick();
  t.fire('pause');
  t.fire('resume');
  await tick();
  assert.equal(t.calls.length, 1);
  stop();
});

test('watch with followRematch stops on a finished match with no rematch to follow', async () => {
  const t = fakeTransport(() => Promise.resolve(finishedView()));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const stop = sdk.matches.watch(UUID, () => undefined, { followRematch: true });
  await tick();
  t.fire('pause');
  t.fire('resume');
  await tick();
  assert.equal(t.calls.length, 1);
  stop();
});

const NOBODY = { mine: false, theirs: false, nextMatchUuid: null, series: { wins: 0, losses: 0, draws: 0 } };

test('watch with followRematch lets go of an old finished match nobody has asked about', async () => {
  // wireView's updatedAt is months back: a game opened from the list.
  const t = fakeTransport(() => Promise.resolve(finishedView({ rematch: NOBODY })));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const stop = sdk.matches.watch(UUID, () => undefined, { followRematch: true });
  await tick();
  t.fire('pause');
  t.fire('resume');
  await tick();
  assert.equal(t.calls.length, 1);
  stop();
});

test('watch with followRematch keeps a match that just ended, though nobody has asked yet', async () => {
  const t = fakeTransport(() =>
    Promise.resolve(finishedView({ rematch: NOBODY, updatedAt: new Date().toISOString() }))
  );
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  const stop = sdk.matches.watch(UUID, () => undefined, { followRematch: true });
  await tick();
  t.fire('pause');
  t.fire('resume');
  await tick();
  assert.equal(t.calls.length, 2, 'the other player may still say yes');
  stop();
});

// ---- a move with no answer

const MOVE = { matchUuid: UUID, version: 1, move: { col: 3 } };

function lostMove(found: () => Promise<unknown>) {
  const t = fakeTransport((type) => (type === 'matches.move' ? reject('bridge/timeout') : found()));
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  return { sdk, calls: t.calls };
}
const landed = (seat: number, version: number) =>
  Promise.resolve(wireView({ version, mySeat: 0, lastMove: { ply: 0, seat, move: { col: 3 }, scoreDelta: 0 } }));

test('a timed-out move that landed resolves with the new view', async () => {
  const { sdk } = lostMove(() => landed(0, 2));
  assert.equal((await sdk.matches.move(MOVE)).version, 2);
});

test('a timed-out move that never landed rejects with the timeout, and is not resent', async () => {
  const { sdk, calls } = lostMove(() => Promise.resolve(wireView({ version: 1 })));
  await assert.rejects(sdk.matches.move(MOVE), { code: 'bridge/timeout' });
  assert.deepEqual(calls.map((c) => c.type), ['matches.move', 'matches.get']);
});

test('a timed-out move in a match that has gone further is a version conflict', async () => {
  const { sdk } = lostMove(() => landed(1, 3));
  await assert.rejects(sdk.matches.move(MOVE), { code: MATCH_ERROR_CODES.versionConflict });
});

test('a timed-out move that cannot be checked rejects with the timeout, and keeps the verb', async () => {
  const { sdk } = lostMove(() => reject('match/failed'));
  await assert.rejects(sdk.matches.move(MOVE), { code: 'bridge/timeout' });
  assert.equal(sdk.capabilities.has('matches.move'), true);
});

// ---- a create with no answer (the end card's Rematch hung on this)

const CREATE = { game: 'connect4', maxPlayers: 2, invitees: [OTHER], open: false };
const NEW = '33333333-3333-4333-8333-333333333333';

function lostCreate(rows: unknown[]) {
  const t = fakeTransport((type) => {
    if (type === 'matches.create') return reject('bridge/timeout');
    return Promise.resolve(type === 'matches.list' ? rows : wireView({ matchUuid: NEW, status: 'lobby', turnSeat: null }));
  });
  const sdk = new OddsRabbitSDK(t.transport);
  t.init();
  return { sdk, calls: t.calls };
}
const fresh = (over: Record<string, unknown> = {}) =>
  wireView({ matchUuid: NEW, status: 'lobby', turnSeat: null, updatedAt: new Date().toISOString(), ...over });

test('a timed-out create that landed opens the match it made', async () => {
  const { sdk, calls } = lostCreate([wireView(), fresh()]);
  assert.equal((await sdk.matches.create(CREATE)).matchUuid, NEW);
  assert.deepEqual(calls.map((c) => c.type), ['matches.create', 'matches.list', 'matches.get']);
});

test('a create that landed before the phone slept is still found', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T12:00:00Z') });
  const made = fresh();
  const f = fakeTransport((type) => {
    if (type === 'matches.create') {
      t.mock.timers.setTime(Date.now() + 10 * 60_000);
      return reject('bridge/timeout');
    }
    return Promise.resolve(type === 'matches.list' ? [made] : made);
  });
  const sdk = new OddsRabbitSDK(f.transport);
  f.init();
  assert.equal((await sdk.matches.create(CREATE)).matchUuid, NEW);
});

test('a timed-out create that never landed rejects, and is not mistaken for another match', async () => {
  const { sdk, calls } = lostCreate([
    wireView(), // same players, long ago
    fresh({ mySeat: 1 }), // their challenge to us
    fresh({ game: 'chess' }),
    fresh({ matchmaking: true }),
    fresh({ players: [{ seat: 0, uuid: UUID, username: 'me', status: 'joined', isSelf: true }] }),
  ]);
  await assert.rejects(sdk.matches.create(CREATE), { code: 'bridge/timeout' });
  assert.deepEqual(calls.map((c) => c.type), ['matches.create', 'matches.list']);
});

// ---- watch: polls that carry a version, and being told to look

const settled = () => new Promise<void>((r) => setImmediate(r));

test('watch sends the version it holds, and keeps its view when nothing changed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const answers: unknown[] = [wireView({ version: 4 }), { unchanged: true }, wireView({ version: 5 })];
  const f = fakeTransport(() => Promise.resolve(answers.shift()));
  const sdk = new OddsRabbitSDK(f.transport);
  f.init();
  const seen: number[] = [];
  const stop = sdk.matches.watch(UUID, (view) => seen.push(view.version));
  await settled();
  t.mock.timers.tick(5000);
  await settled();
  assert.deepEqual(seen, [4]);
  t.mock.timers.tick(5000);
  await settled();
  assert.deepEqual(seen, [4, 5]);
  assert.deepEqual(
    f.calls.map((c) => (c.payload as { ifVersion?: number }).ifVersion),
    [undefined, 4, 4]
  );
  stop();
});

test('match-changed makes watch look at once, and again if a request was already out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fakeTransport(() => Promise.resolve(wireView({ version: 1 })));
  const sdk = new OddsRabbitSDK(f.transport);
  f.init();
  const stop = sdk.matches.watch(UUID, () => undefined);
  f.fire('match-changed'); // the first request is still out
  await settled();
  assert.equal(f.calls.length, 2);
  await settled();
  f.fire('match-changed');
  assert.equal(f.calls.length, 3);
  await settled();
  // One timer, not one per nudge.
  t.mock.timers.tick(5000);
  assert.equal(f.calls.length, 4);
  await settled();
  stop();
  f.fire('match-changed');
  assert.equal(f.calls.length, 4);
});
