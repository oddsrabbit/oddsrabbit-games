import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import { MatchViewSchema, type MatchView } from '../schemas/messages';
import { createLocalGames, type LocalOptions } from './computer';
import { rules } from './dev/connect4';
import { at, resultOf } from './words';

const me = { uuid: '11111111-1111-4111-8111-111111111111', username: 'tester', avatar: null };

/** Always first (random 0), with the computer answering in the first open column. */
function setup(over: Partial<LocalOptions> = {}, kept: Record<string, string> = {}) {
  const storage = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) };
  let clock = 1_800_000_000_000;
  const open = () => createLocalGames(
    {
      rules,
      levels: [{ id: 'easy', name: 'Easy', blurb: '' }],
      choose: (state) => ({ col: [6, 5, 4, 3, 2, 1, 0].find((c) => state.board[5]![c] === null) }),
    },
    { gameId: 'connect4', key: 'k', me, storage, thinkMs: 10, now: () => ++clock, random: () => 0, ...over }
  );
  return { open, kept };
}

test('the computer answers while the game is watched, and only then', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const games = setup().open();
  const g = games.create('easy');
  assert.equal(g.isMyTurn, true);
  const seen: MatchView[] = [];
  const stop = games.watch(g.matchUuid, (v) => seen.push(v));
  assert.equal(games.move(g.matchUuid, { col: 0 }).isMyTurn, false);
  mock.timers.tick(10);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0]!.lastMove, { ply: 1, seat: 1, move: { col: 6 }, scoreDelta: 0 });
  assert.equal(seen[0]!.isMyTurn, true);
  games.move(g.matchUuid, { col: 0 });
  stop();
  mock.timers.tick(100);
  assert.equal(seen.length, 1);
  games.watch(g.matchUuid, (v) => seen.push(v));
  mock.timers.tick(10);
  assert.equal(seen.length, 2);
  mock.timers.reset();
});

test('a view is the shape the shared screens read, and never offers a nudge', () => {
  const v = setup().open().create('easy');
  // Its id is the one thing that isn't the server's: it never crosses the bridge.
  assert.doesNotThrow(() => MatchViewSchema.parse({
    ...v, matchUuid: me.uuid, players: v.players.map((p) => ({ ...p, uuid: me.uuid })),
  }));
  assert.equal(v.turnStartedAt, null);
  assert.equal(at(v.players[1]), 'Easy bot');
});

test('games survive a reload; finished and damaged ones do not', () => {
  const { open, kept } = setup();
  const games = open();
  const g = games.create('easy');
  games.move(g.matchUuid, { col: 2 });
  games.resign(games.create('easy').matchUuid);
  const again = open();
  assert.deepEqual(again.list().map((m) => m.matchUuid), [g.matchUuid]);
  assert.equal(again.get(g.matchUuid).lastMove!.move.col, 2);
  kept.k = JSON.stringify([{ ...JSON.parse(kept.k!)[0], moves: [{ col: 99 }] }]);
  assert.deepEqual(open().list(), []);
  kept.k = 'not json';
  assert.deepEqual(open().list(), []);
});

test('a game keeps the seed it started with, and one saved without a seed still opens', () => {
  const given: (number | undefined)[] = [];
  const kept: Record<string, string> = {};
  const storage = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) };
  const open = () => createLocalGames(
    { rules: { ...rules, initial: (seats, seed) => { given.push(seed); return rules.initial(seats); } }, levels: [{ id: 'easy', name: 'Easy', blurb: '' }], choose: () => ({ col: 6 }) },
    { gameId: 'connect4', key: 'k', me, storage, random: () => 0.25 }
  );
  open().create('easy');
  open();
  assert.deepEqual([...new Set(given)], [2 ** 29]);
  const { seed: _seed, ...old } = JSON.parse(kept.k!)[0];
  kept.k = JSON.stringify([old]);
  assert.equal(open().list().length, 1);
  assert.equal(given.at(-1), undefined);
});

test('a new move is played on from the last position, not from the start', () => {
  let played = 0;
  const games = createLocalGames(
    { rules: { ...rules, apply: (state, seat, move) => { played++; return rules.apply(state, seat, move); } }, levels: [{ id: 'easy', name: 'Easy', blurb: '' }], choose: () => ({ col: 6 }) },
    { gameId: 'connect4', key: 'k', me, storage: null, thinkMs: 10, random: () => 0 }
  );
  mock.timers.enable({ apis: ['setTimeout'] });
  const { matchUuid } = games.create('easy');
  games.watch(matchUuid, () => undefined);
  for (const col of [0, 1]) {
    games.move(matchUuid, { col });
    mock.timers.tick(10);
  }
  // Four moves, and the player's two were checked first.
  assert.equal(played, 6);
  mock.timers.reset();
});

test('a guest’s games move to their account when they sign in', () => {
  const { open, kept } = setup();
  const g = open().create('easy');
  const signedIn = setup({ key: 'mine', adopt: 'k' }, kept);
  assert.deepEqual(signedIn.open().list().map((m) => m.matchUuid), [g.matchUuid]);
  assert.equal(kept.k, '[]');
  // Kept under the account from here on.
  assert.deepEqual(signedIn.open().list().map((m) => m.matchUuid), [g.matchUuid]);
});

test('moves are refused as the server refuses them', () => {
  const games = setup().open();
  const { matchUuid } = games.create('easy');
  assert.throws(() => games.move(matchUuid, { col: 9 }), { code: 'match/illegal-move' });
  games.move(matchUuid, { col: 0 });
  assert.throws(() => games.move(matchUuid, { col: 0 }), { code: 'match/not-your-turn' });
  assert.throws(() => games.get('gone'), { code: 'match/not-found' });
});

test('taking back returns to the turn before the last move, whoever moved since', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const games = setup().open();
  const { matchUuid } = games.create('easy');
  assert.equal(games.canUndo(matchUuid), false);
  games.watch(matchUuid, () => undefined);
  const first = games.move(matchUuid, { col: 0 });
  // Before the computer has answered: its answer must not land afterwards.
  const back = games.undo(matchUuid);
  assert.ok(back.version > first.version);
  assert.deepEqual([back.isMyTurn, back.lastMove], [true, null]);
  mock.timers.tick(100);
  assert.equal(games.get(matchUuid).lastMove, null);
  games.move(matchUuid, { col: 1 });
  mock.timers.tick(10);
  assert.equal(games.undo(matchUuid).lastMove, null);
  mock.timers.reset();
});

test('a game with secrets has no take-backs', () => {
  const computer = { rules, levels: [{ id: 'easy', name: 'Easy', blurb: '' }], choose: () => ({ col: 6 }), undo: false };
  const games = createLocalGames(computer, { gameId: 'connect4', key: 'k', me, storage: null, random: () => 0 });
  const { matchUuid } = games.create('easy');
  games.move(matchUuid, { col: 0 });
  assert.equal(games.canUndo(matchUuid), false);
  assert.equal(games.undo(matchUuid).lastMove?.move.col, 0);
});

test('a resigned game is lost, and playing again swaps who starts', () => {
  const games = setup().open();
  const g = games.create('easy');
  const lost = games.resign(g.matchUuid);
  assert.equal(resultOf(lost), 'resigned');
  assert.equal(lost.winnerSeat, 1);
  assert.equal(games.again(g.matchUuid).mySeat, 1);
});
