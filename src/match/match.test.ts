import assert from 'node:assert/strict';
import test from 'node:test';

import { MatchViewSchema, type MatchChatMessage } from '../schemas/messages';
import { mergeMessages } from './chat';
import { rules, type State } from './dev/connect4';
import { FAKE_PEOPLE, FakeMatches } from './fake-server';
import { ago, errorText, isMine, opponentNames, parseJoinCode, resultOf, seriesText, waitedMs } from './words';

const DAY = 24 * 3600 * 1000;
const pip = FAKE_PEOPLE[0]!;

/** A server whose other players move only when `run()` is called. */
function setup(over: Partial<ConstructorParameters<typeof FakeMatches<State>>[0]> = {}) {
  const queue: (() => void)[] = [];
  let changes = 0;
  const server = new FakeMatches<State>({
    game: 'connect4', rules, now: () => Date.parse('2026-12-21T12:00:00Z'), random: () => 0,
    later: (fn) => void queue.push(fn), onChange: () => void changes++, ...over,
  });
  const get = (uuid: string) => MatchViewSchema.parse(server.handle('matches.get', { matchUuid: uuid }));
  return { server, get, run: () => queue.splice(0).forEach((fn) => fn()), changes: () => changes };
}

test('an invite link, a share message and a bare code all give the code', () => {
  assert.equal(parseJoinCode('https://www.oddsrabbit.com/games/chess/?target=join&code=abc123'), 'ABC123');
  assert.equal(parseJoinCode('Play me at Chess on OddsRabbit — join with code R4BB1T: https://x.y/'), 'R4BB1T');
  assert.equal(parseJoinCode(' hop-s42 '), 'HOPS42');
  assert.equal(parseJoinCode('see you there'), null);
});

test('ages are short on a row and in words for a screen reader', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const back = (ms: number) => new Date(now - ms).toISOString();
  assert.equal(ago(back(5 * 60_000), false, now), '5m');
  assert.equal(ago(back(3_600_000), true, now), '1 hour ago');
  assert.equal(ago(back(3 * DAY), false, now), '3d');
  assert.equal(ago(null, false, now), '');
});

test('an error with nothing to say shows its code', () => {
  assert.equal(errorText({ code: 'match/illegal-move', message: 'That column is full.' }, 'x'), 'That column is full.');
  assert.equal(errorText({ code: 'match/failed', message: 'Match operation failed.' }, 'x'), 'Match operation failed. (match/failed)');
  assert.equal(errorText(null, 'Couldn’t.'), 'Couldn’t.');
});

test('chat pages merge once each, oldest first', () => {
  const m = (id: string, sentAt: string) => ({ messageUuid: id, sentAt }) as MatchChatMessage;
  const a = m('a', '2026-01-01T00:00:00Z');
  const b = m('b', '2026-01-02T00:00:00Z');
  assert.deepEqual(mergeMessages([b], [a, b]), { messages: [a, b], fresh: [a] });
});

test('a whole game: every view fits the SDK, turns pass, and the result reads right', () => {
  const { server, get, run, changes } = setup();
  const m = server.add([pip]);
  let view = get(m.uuid);
  assert.ok(isMine(view));
  // The other player fills the middle; four up the left edge wins.
  for (let i = 0; i < 4; i++) {
    server.handle('matches.move', { matchUuid: m.uuid, version: view.version, move: { col: 0 } });
    run();
    view = get(m.uuid);
  }
  assert.equal(view.status, 'finished');
  assert.equal(resultOf(view), 'won');
  assert.equal(opponentNames(view), '@pip_fan');
  assert.equal(changes(), 4);
  assert.equal(seriesText(view), null, 'a first game has no series');
});

test('the server refuses what the real one does', () => {
  const { server, get } = setup();
  const m = server.add([pip]);
  const move = (over: object) => () => server.handle('matches.move', { matchUuid: m.uuid, version: 1, move: { col: 0 }, ...over });
  assert.throws(move({ version: 0 }), { code: 'match/version-conflict' });
  assert.throws(move({ move: { col: 9 } }), { code: 'match/illegal-move' });
  assert.throws(() => server.handle('matches.create', { game: 'chess', maxPlayers: 2 }), { code: 'match/not-allowed' });
  move({})();
  assert.throws(move({ version: 2 }), { code: 'match/not-your-turn' });
  assert.throws(() => server.handle('matches.claim', { matchUuid: m.uuid }), { code: 'match/too-soon' });
  assert.deepEqual(server.handle('matches.get', { matchUuid: m.uuid, ifVersion: 2 }), { unchanged: true });
  server.idle(m, 15 * DAY);
  assert.equal(waitedMs(get(m.uuid), Date.parse('2026-12-21T12:00:00Z')), 15 * DAY);
  server.handle('matches.claim', { matchUuid: m.uuid });
  assert.equal(get(m.uuid).status, 'finished');
});

test('a table with an open seat has a code the SDK accepts, and starts once it fills', () => {
  const { server, get, run } = setup();
  const made = MatchViewSchema.parse(server.handle('matches.create', { game: 'connect4', maxPlayers: 2, open: true }));
  assert.ok(made.joinCode);
  assert.equal(parseJoinCode(made.joinCode), made.joinCode);
  run();
  assert.equal(get(made.matchUuid).status, 'active');
});

test('leaving a table that has just started changes nothing', () => {
  const { server, get, run } = setup();
  const made = MatchViewSchema.parse(server.handle('matches.quick', { game: 'connect4' }));
  run();
  const left = MatchViewSchema.parse(server.handle('matches.resign', { matchUuid: made.matchUuid, onlyIfLobby: true }));
  assert.equal(left.status, 'active');
  assert.equal(get(made.matchUuid).status, 'active');
});

test('a move that says `again` keeps the turn', () => {
  const { server, get, changes } = setup({ rules: { ...rules, apply: (s, seat, mv) => ({ ...rules.apply(s, seat, mv), again: mv.col === 6 }) } });
  const m = server.add([pip]);
  server.handle('matches.move', { matchUuid: m.uuid, version: 1, move: { col: 6 } });
  assert.ok(isMine(get(m.uuid)));
  server.handle('matches.move', { matchUuid: m.uuid, version: 2, move: { col: 0 } });
  assert.ok(!isMine(get(m.uuid)));
  assert.equal(changes(), 0);
});

test('a rematch starts once both have said yes', () => {
  const { server, get } = setup();
  const m = server.add([pip]);
  server.handle('matches.resign', { matchUuid: m.uuid });
  assert.equal(resultOf(get(m.uuid)), 'resigned');
  const asked = server.handle('matches.rematch', { matchUuid: m.uuid }) as { next: unknown };
  assert.equal(asked.next, null);
  server.offerRematch(m);
  const next = get(m.uuid).rematch!.nextMatchUuid!;
  assert.equal(get(next).status, 'active');
});
