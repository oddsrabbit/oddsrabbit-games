// Stands in for the OddsRabbit host around a match game's page, in the page's
// one <iframe>, with a few games to look at. URL options:
//   user=0      signed out            games=0   no games yet
//   old=1       a host without quick match, rematch, search or chat
//   theme=dark  open=n (the nth game) join=CODE (HOPS42 works)  ms=…  the others' pace
//   safe=1      a phone's status bar and home indicator, and the app's back button

import { FAKE_ME, FAKE_PEOPLE, FakeMatches, type FakeRules } from '../fake-server';

export interface DevHostOptions<S> {
  game: string;
  rules: FakeRules<S>;
  /** Moves already made in the first game, the player's first. Stop on their turn. */
  opening: Record<string, unknown>[];
  /** A whole game, won by whoever moved first. */
  won?: Record<string, unknown>[];
}

export function startDevHost<S>({ game, rules, opening, won }: DevHostOptions<S>): void {
  const q = new URLSearchParams(location.search);
  const frame = document.querySelector('iframe')!;
  const send = (message: unknown): void => frame.contentWindow!.postMessage(message, '*');
  const DAY = 24 * 3600 * 1000;

  const server = new FakeMatches({
    game,
    rules,
    delayMs: Number(q.get('ms') ?? 1500),
    onChange: () => send({ type: 'lifecycle', event: 'match-changed' }),
  });
  (window as unknown as { server: unknown }).server = server;

  if (q.get('games') !== '0') {
    const [pip, hopper, clover] = FAKE_PEOPLE as [typeof FAKE_ME, typeof FAKE_ME, typeof FAKE_ME];
    const mine = server.add([pip]);
    const playOut = (m: typeof mine, moves: Record<string, unknown>[]): void => {
      for (const move of moves) {
        const { state, again } = rules.apply(m.state, m.turn, move);
        m.state = state;
        m.history.push({ ply: m.history.length, seat: m.turn, move, scoreDelta: 0 });
        if (!again) m.turn = 1 - m.turn;
      }
    };
    playOut(mine, opening);
    server.say(mine, pip, 'good luck!');
    server.idle(server.add([hopper], { mySeat: 1, away: true }), 15 * DAY);
    const asked = server.add([clover], { mySeat: 1, lobby: true });
    asked.players[1]!.status = 'invited';
    const done = server.add([hopper]);
    done.status = 'finished';
    done.winner = won ? 0 : 1;
    if (won) playOut(done, won);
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
  frame.addEventListener('load', () => {
    if (q.get('safe') === '1') {
      const root = frame.contentDocument!.documentElement.style;
      for (const [name, value] of [['safe-top', '54px'], ['safe-bottom', '30px'], ['chrome-height', '56px'], ['chrome-start', '56px']]) {
        root.setProperty(`--oddsrabbit-${name}`, value!);
      }
    }
    send(init);
  });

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
}
