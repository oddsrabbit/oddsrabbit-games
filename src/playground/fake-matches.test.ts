import assert from 'node:assert/strict';
import test from 'node:test';

import { BridgeRequestSchema, type BridgeError } from '../schemas/messages';
import { OddsRabbitSDK, type OpenMove } from '../sdk/sdk';
import type { BridgeTransport, InitHandler } from '../sdk/transport';
import { FakeOpenMatches, OPEN_MATCH_VERBS } from './fake-matches';
import { DEFAULT_PLAYER, FRIENDS, type Person } from './fake-platform';

// Each player gets a real SDK, so every answer has to survive its parsing.

const DAY = 86_400_000;
const [MIKA, JUNO] = FRIENDS as [Person, Person];

function setup() {
  let clock = Date.parse('2026-12-22T12:00:00Z');
  let n = 0;
  const server = new FakeOpenMatches(
    { matches: [] },
    () => clock,
    () => `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`,
    () => 0 // the creator goes first
  );
  const as = (person: Person) => {
    let init: InitHandler | null = null;
    const transport = {
      request: async (type: string, payload?: unknown) => {
        const parsed = BridgeRequestSchema.safeParse({ type, correlationId: 'c'.repeat(24), payload });
        if (!parsed.success) throw { code: 'bridge/invalid-request', message: type } satisfies BridgeError;
        // Through JSON, as between two tabs and over the bridge.
        server.state = JSON.parse(JSON.stringify(server.state));
        return JSON.parse(JSON.stringify(server.handle(person, type, payload as Record<string, unknown>)));
      },
      onInit: (h: InitHandler) => ((init = h), () => undefined),
      onLifecycle: () => () => undefined,
    };
    const sdk = new OddsRabbitSDK(transport as unknown as BridgeTransport);
    init!({
      type: 'init', user: { ...DEFAULT_PLAYER, ...person }, sessionToken: null, expiresAt: null, capabilities: OPEN_MATCH_VERBS,
    } as Parameters<InitHandler>[0]);
    return sdk.matches;
  };
  return { server, me: as(DEFAULT_PLAYER), mika: as(MIKA), juno: as(JUNO), tick: (ms: number) => (clock += ms) };
}

const move = (m: { matchUuid: string; version: number }, body: OpenMove) => ({
  matchUuid: m.matchUuid, version: m.version, move: body,
});

test('a table by code: it starts when it fills, turns pass, and the log is what both replay', async () => {
  const { me, mika } = setup();
  const table = await me.create({ game: 'open', maxPlayers: 2, open: true });
  assert.equal(table.status, 'lobby');
  const joined = await mika.join({ joinCode: table.joinCode! });
  assert.equal(joined.status, 'active');
  assert.equal(joined.isMyTurn, false);

  let mine = await me.get({ matchUuid: table.matchUuid });
  assert.equal(mine.view.seed, joined.view.seed);
  mine = await me.move(move(mine, { data: '{"0":"a","x":{}}', next: 'again' }));
  assert.ok(mine.isMyTurn);
  mine = await me.move(move(mine, { data: 'b' }));
  assert.ok(!mine.isMyTurn);
  const theirs = await mika.get({ matchUuid: table.matchUuid });
  assert.deepEqual(
    (theirs.view.history as { move: OpenMove }[]).map((h) => h.move.data),
    ['{"0":"a","x":{}}', 'b']
  );
  const done = await mika.move(move(theirs, { data: 'c', end: { winner: 1 } }));
  assert.deepEqual([done.status, done.winnerSeat], ['finished', 1]);
});

test('an invited player has no name until they accept', async () => {
  const { server, me, mika } = setup();
  const m = server.invite(DEFAULT_PLAYER, [MIKA], 3);
  const before = await me.get({ matchUuid: m.uuid });
  assert.deepEqual(before.players.map((p) => p.username), ['player', 'Invited player']);
  assert.ok(!JSON.stringify(before).includes(MIKA.uuid));
  assert.ok(before.joinCode, 'the third seat has a code');
  assert.equal((await mika.get({ matchUuid: m.uuid })).mySeatStatus, 'invited');
  await mika.join({ matchUuid: m.uuid });
  assert.deepEqual((await me.get({ matchUuid: m.uuid })).players.map((p) => p.username), ['player', 'mika']);
});

test('a table that closed stays closed when an invited player accepts late', async () => {
  const { server, me, mika } = setup();
  const { uuid: matchUuid } = server.invite(DEFAULT_PLAYER, [MIKA], 2);
  assert.equal((await me.resign({ matchUuid })).status, 'abandoned');
  const late = await mika.join({ matchUuid });
  assert.deepEqual([late.status, late.mySeatStatus, late.view], ['abandoned', 'invited', {}]);
});

test('what the server refuses, this refuses', async () => {
  const { server, me, mika, juno } = setup();
  const code = (c: string) => ({ code: c });
  await assert.rejects(me.create({ game: 'chess', maxPlayers: 2, open: true }), code('match/not-allowed'));
  await assert.rejects(me.create({ game: 'open', maxPlayers: 2, invitees: [MIKA.uuid] }), code('match/not-allowed'));
  await assert.rejects(me.chat({ matchUuid: MIKA.uuid }), code('match/not-found'));
  const table = await me.create({ game: 'open', maxPlayers: 2, open: true });
  await assert.rejects(me.chat({ matchUuid: table.matchUuid }), code('match/not-allowed'));
  await assert.rejects(juno.get({ matchUuid: table.matchUuid }), code('match/not-found'));
  await mika.join({ joinCode: table.joinCode! });
  const mine = await me.get({ matchUuid: table.matchUuid });
  await assert.rejects(mika.move(move(mine, { data: '' })), code('match/not-your-turn'));
  await assert.rejects(me.move({ ...move(mine, {}), version: 1 }), code('match/version-conflict'));
  await assert.rejects(me.move(move(mine, { data: 'x'.repeat(1025) })), code('match/illegal-move'));
  await assert.rejects(me.move(move(mine, { data: { col: 3 } as unknown as string })), code('match/illegal-move'));
  await assert.rejects(me.move(move(mine, { end: { winner: 5 } })), code('match/illegal-move'));
  for (let i = 0; i < 10; i++) server.invite(JUNO, [MIKA], 2);
  await assert.rejects(juno.create({ game: 'open', maxPlayers: 2, open: true }), code('match/too-many-tables'));
});

test('two players looking for an opponent meet', async () => {
  const { me, mika } = setup();
  const waiting = await me.quick({ game: 'open' });
  assert.deepEqual([waiting.status, waiting.matchmaking, waiting.joinCode], ['lobby', true, null]);
  assert.equal((await me.quick({ game: 'open' })).matchUuid, waiting.matchUuid);
  const met = await mika.quick({ game: 'open' });
  assert.deepEqual([met.matchUuid, met.status], [waiting.matchUuid, 'active']);
});

test('a quiet opponent: nudge after a day, end it as a draw after 14', async () => {
  const { me, mika, tick } = setup();
  const { matchUuid } = await me.create({ game: 'open', maxPlayers: 2, open: true }).then((t) => mika.join({ joinCode: t.joinCode! }));
  await assert.rejects(mika.nudge({ matchUuid }), { code: 'match/too-soon', message: 'You can nudge in 1 day.' });
  tick(DAY);
  await mika.nudge({ matchUuid });
  tick(DAY - 90 * 60_000);
  await assert.rejects(mika.nudge({ matchUuid }), { code: 'match/too-soon', message: 'You can nudge again in 2 hours.' });
  tick(90 * 60_000);
  tick(12 * DAY);
  const over = await mika.claim({ matchUuid });
  assert.deepEqual([over.status, over.winnerSeat], ['finished', null]);
});

test('a rematch needs both, and the score between them carries on', async () => {
  const { me, mika } = setup();
  const { matchUuid } = await me.create({ game: 'open', maxPlayers: 2, open: true }).then((t) => mika.join({ joinCode: t.joinCode! }));
  await mika.resign({ matchUuid });
  assert.equal((await me.rematch({ matchUuid })).next, null);
  assert.equal((await mika.get({ matchUuid })).rematch?.theirs, true);
  const { match, next } = await mika.rematch({ matchUuid });
  assert.equal(next?.status, 'active');
  assert.deepEqual(match.rematch?.series, { wins: 0, losses: 1, draws: 0 });
});

test('three players: one leaves and the others play on', async () => {
  const { me, mika, juno } = setup();
  const t = await me.create({ game: 'open', maxPlayers: 3, open: true });
  await mika.join({ joinCode: t.joinCode! });
  await juno.join({ joinCode: t.joinCode! });
  await me.resign({ matchUuid: t.matchUuid });
  const theirs = await mika.get({ matchUuid: t.matchUuid });
  assert.deepEqual([theirs.status, theirs.isMyTurn], ['active', true]);
  await mika.move(move(theirs, { data: '' }));
  assert.equal((await juno.get({ matchUuid: t.matchUuid })).isMyTurn, true);
});
