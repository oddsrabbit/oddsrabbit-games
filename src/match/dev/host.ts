// Stands in for the OddsRabbit host around the demo. URL options:
//   user=0      signed out            games=0   no games yet
//   old=1       a host without quick match, rematch, search or chat
//   theme=dark  open=n (the nth game) join=CODE (HOPS42 works)  ms=…  the others' pace

import { FAKE_ME, FAKE_PEOPLE, FakeMatches } from '../fake-server';
import { rules } from './connect4';

const q = new URLSearchParams(location.search);
const frame = document.querySelector('iframe')!;
const send = (message: unknown): void => frame.contentWindow!.postMessage(message, '*');
const DAY = 24 * 3600 * 1000;

const server = new FakeMatches({
  game: 'connect4',
  rules,
  delayMs: Number(q.get('ms') ?? 1500),
  onChange: () => send({ type: 'lifecycle', event: 'match-changed' }),
});
(window as unknown as { server: unknown }).server = server;

if (q.get('games') !== '0') {
  const [pip, hopper, clover] = FAKE_PEOPLE as [typeof FAKE_ME, typeof FAKE_ME, typeof FAKE_ME];
  const mine = server.add([pip]);
  for (const col of [3, 2, 3, 2]) {
    mine.state = rules.apply(mine.state, mine.history.length % 2, { col }).state;
    mine.history.push({ ply: mine.history.length, seat: mine.history.length % 2, move: { col }, scoreDelta: 0 });
  }
  server.say(mine, pip, 'good luck!');
  server.idle(server.add([hopper], { mySeat: 1, away: true }), 15 * DAY);
  const asked = server.add([clover], { mySeat: 1, lobby: true });
  asked.players[1]!.status = 'invited';
  const done = server.add([hopper]);
  done.status = 'finished';
  done.winner = 1;
}

const verbs = ['create', 'join', 'list', 'get', 'move', 'resign', 'invitable', 'nudge', 'claim'];
if (q.get('old') !== '1') verbs.push('quick', 'rematch', 'searchPlayers', 'chat', 'chatSend');
const capabilities = [...verbs.map((v) => `matches.${v}`), 'actions.share', 'actions.haptic', 'actions.requestSignIn', 'actions.showGameInfo'];

const nth = [...server.matches.keys()][Number(q.get('open')) - 1];
const init = {
  type: 'init',
  user: q.get('user') === '0' ? null : { uuid: FAKE_ME.uuid, username: FAKE_ME.username, avatar: null, createdAt: null, supporter: false },
  sessionToken: null, expiresAt: null, capabilities,
  colorScheme: q.get('theme') === 'dark' ? 'dark' : 'light',
  initialState: nth ? { target: 'match', matchUuid: nth } : q.get('join') ? { target: 'join', joinCode: q.get('join') } : undefined,
};
frame.addEventListener('load', () => send(init));

addEventListener('message', (e: MessageEvent<{ type: string; correlationId?: string; payload?: Record<string, unknown> }>) => {
  const { type, correlationId, payload } = e.data;
  if (e.source !== frame.contentWindow || !correlationId) return;
  setTimeout(() => {
    try {
      const result = type.startsWith('matches.') ? server.handle(type, payload) : null;
      send({ type: 'response', correlationId, ok: true, result });
    } catch (error) {
      send({ type: 'response', correlationId, ok: false, error });
    }
  }, 40);
});
