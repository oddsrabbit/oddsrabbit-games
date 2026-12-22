// A match server in memory, for running a match game without the platform:
// MatchService's behaviour for one player, refereed by the game's own rules.
// Never shipped in a game. The other seats play themselves.

import { MATCH_CLAIM_AFTER_SECONDS, MATCH_ERROR_CODES, MATCH_NUDGE_AFTER_SECONDS } from '../schemas/messages';

export interface FakeRules<S> {
  initial(seats: number): S;
  /** Throws an Error with the reason when the move isn't legal. `again` keeps the turn. */
  apply(state: S, seat: number, move: Record<string, unknown>): { state: S; again?: boolean };
  /** Null while the game goes on; `winner: null` is a draw. */
  outcome(state: S): { winner: number | null } | null;
  /** What a seat may see. */
  view(state: S, seat: number): Record<string, unknown>;
  /** A move for the players this server plays. */
  choose(state: S, seat: number): Record<string, unknown>;
}

export interface FakePerson { uuid: string; username: string; avatar: null; relation: 'mutual' | 'following' | 'follower' | 'none' }

type Status = 'invited' | 'joined' | 'resigned' | 'forfeited';
interface Move { ply: number; seat: number; move: Record<string, unknown>; scoreDelta: number }
interface Match<S> {
  uuid: string;
  status: 'lobby' | 'active' | 'finished' | 'abandoned';
  version: number;
  seats: number;
  players: { seat: number; person: FakePerson; status: Status }[];
  joinCode: string | null;
  matchmaking: boolean;
  state: S;
  turn: number;
  turnStartedAt: number;
  updatedAt: number;
  winner: number | null;
  history: Move[];
  chat: { messageUuid: string; person: FakePerson; text: string; at: number; nonce: string | null }[];
  chatSeen: number;
  rematch: { mine: boolean; theirs: boolean; next: string | null };
  away: boolean;
}

const uuid = (n: number, head: string): string => `${head.repeat(8)}-${head.repeat(4)}-4${head.repeat(3)}-8${head.repeat(3)}-${String(n).padStart(12, '0')}`;
export const FAKE_ME: FakePerson = { uuid: uuid(1, '1'), username: 'tester', avatar: null, relation: 'none' };
const person = (n: number, username: string, relation: FakePerson['relation']): FakePerson => ({ uuid: uuid(n, '2'), username, avatar: null, relation });
export const FAKE_PEOPLE = [person(1, 'pip_fan', 'mutual'), person(2, 'hopper', 'following'), person(3, 'clover', 'follower')];
const STRANGERS = [person(4, 'rabbit_racer', 'none'), person(5, 'radish_king', 'none')];

export interface FakeOptions<S> {
  game: string;
  rules: FakeRules<S>;
  minSeats?: number;
  maxSeats?: number;
  /** How long the others take. */
  delayMs?: number;
  now?: () => number;
  later?: (run: () => void, ms: number) => void;
  random?: () => number;
  /** A turn came to the player, or a game ended: what makes a host send `match-changed`. */
  onChange?: () => void;
}

const no = (code: string, message: string): never => {
  throw { code, message };
};

export class FakeMatches<S> {
  readonly matches = new Map<string, Match<S>>();
  private count = 0;
  private readonly o: Required<FakeOptions<S>>;

  constructor(options: FakeOptions<S>) {
    this.o = {
      minSeats: 2, maxSeats: 2, delayMs: 1500, now: Date.now, random: Math.random,
      later: (run, ms) => void setTimeout(run, ms), onChange: () => undefined, ...options,
    };
  }

  /** A match against `others`, already under way unless `lobby`. `away`: they never move. */
  add(others: FakePerson[], options: { seats?: number; lobby?: boolean; first?: number; mySeat?: number; away?: boolean } = {}): Match<S> {
    const seats = options.seats ?? others.length + 1;
    const people = [...others];
    people.splice(options.mySeat ?? 0, 0, FAKE_ME);
    const m: Match<S> = {
      uuid: uuid(++this.count, 'a'), status: options.lobby ? 'lobby' : 'active', version: 1, seats,
      players: people.map((p, seat) => ({ seat, person: p, status: 'joined' })),
      joinCode: null, matchmaking: false, state: this.o.rules.initial(seats), turn: options.first ?? 0,
      turnStartedAt: this.o.now(), updatedAt: this.o.now(), winner: null, history: [], chat: [], chatSeen: 0,
      rematch: { mine: false, theirs: false, next: null }, away: options.away ?? false,
    };
    this.matches.set(m.uuid, m);
    if (m.status === 'active') this.othersPlay(m);
    return m;
  }

  /** Answer one `matches.*` request, or throw the `{ code, message }` the server would. */
  handle(type: string, payload: Record<string, unknown> = {}): unknown {
    const verb = type.replace('matches.', '');
    if (verb === 'list') {
      return [...this.matches.values()].map((m) => {
        const { view: _view, joinCode: _code, rematch: _rematch, ...summary } = this.view(m);
        return summary;
      });
    }
    if (verb === 'invitable') return payload.offset ? [] : FAKE_PEOPLE;
    if (verb === 'searchPlayers') {
      const q = String(payload.query).toLowerCase();
      return [...FAKE_PEOPLE, ...STRANGERS].filter((p) => p.username.startsWith(q));
    }
    if (verb === 'quick') return this.quick(payload);
    if (verb === 'create') return this.create(payload);
    if (verb === 'join' && payload.joinCode) return this.joinCode(String(payload.joinCode));

    const m = this.matches.get(String(payload.matchUuid)) ?? no(MATCH_ERROR_CODES.notFound, 'No such match.');
    const me = this.me(m);
    switch (verb) {
      case 'get':
        return payload.ifVersion === m.version ? { unchanged: true } : this.view(m);
      case 'join':
        for (const p of m.players) p.status = 'joined';
        this.start(m);
        return this.view(m);
      case 'move':
        if (m.status !== 'active' || m.turn !== me.seat) no(MATCH_ERROR_CODES.notYourTurn, 'It is not your turn.');
        if (payload.version !== m.version) no(MATCH_ERROR_CODES.versionConflict, 'The match has changed since you last looked.');
        this.play(m, me.seat, payload.move as Record<string, unknown>);
        return this.view(m);
      case 'nudge':
        this.requireWait(m, MATCH_NUDGE_AFTER_SECONDS, 'You can’t nudge yet.');
        return { nudgedAt: new Date(this.o.now()).toISOString() };
      case 'claim': {
        this.requireWait(m, MATCH_CLAIM_AFTER_SECONDS, 'You can’t end this game yet.');
        const idle = m.players.find((p) => p.seat === m.turn)!;
        this.record(m, idle.seat, { type: 'claim', claimedBy: me.seat });
        this.leave(m, idle, 'forfeited');
        return this.view(m);
      }
      case 'resign':
        if (payload.onlyIfLobby && m.status !== 'lobby') return this.view(m);
        if (m.status === 'lobby') {
          m.status = 'abandoned';
          this.touch(m);
        } else this.leave(m, me, 'resigned');
        return this.view(m);
      case 'rematch':
        return this.rematch(m, payload.want !== false);
      case 'chat': {
        const end = payload.before ? m.chat.findIndex((c) => c.messageUuid === payload.before) : m.chat.length;
        const from = Math.max(0, end - Number(payload.limit ?? 30));
        if (payload.markSeen) m.chatSeen = m.chat.length;
        return {
          conversationUuid: m.chat.length ? m.uuid : null,
          messages: m.chat.slice(from, end).map((c) => this.message(m, c)),
          unread: m.chat.length - m.chatSeen, hasMore: from > 0,
        };
      }
      case 'chatSend': {
        const sent = m.chat.find((c) => c.nonce && c.nonce === payload.nonce) ?? this.say(m, FAKE_ME, String(payload.text), String(payload.nonce ?? '') || null);
        m.chatSeen = m.chat.length;
        return this.message(m, sent);
      }
    }
    return no(MATCH_ERROR_CODES.unsupported, 'This game has no such feature.');
  }

  /** The other player says they're up for another. */
  offerRematch(m: Match<S>): void {
    m.rematch.theirs = true;
    if (m.rematch.mine) m.rematch.next = this.add(this.others(m)).uuid;
    this.touch(m);
  }

  say(m: Match<S>, who: FakePerson, text: string, nonce: string | null = null): Match<S>['chat'][number] {
    const c = { messageUuid: uuid(++this.count, 'c'), person: who, text, at: this.o.now(), nonce };
    m.chat.push(c);
    return c;
  }

  /** As if the seat on turn got it this long ago. */
  idle(m: Match<S>, ms: number): void {
    m.turnStartedAt = m.updatedAt = this.o.now() - ms;
  }

  private me(m: Match<S>) {
    return m.players.find((p) => p.person === FAKE_ME)!;
  }
  private others(m: Match<S>): FakePerson[] {
    return m.players.map((p) => p.person).filter((p) => p !== FAKE_ME);
  }
  private touch(m: Match<S>): void {
    m.version++;
    m.updatedAt = this.o.now();
  }
  private record(m: Match<S>, seat: number, move: Record<string, unknown>): void {
    m.history.push({ ply: m.history.length, seat, move, scoreDelta: 0 });
    this.touch(m);
  }
  private requireWait(m: Match<S>, seconds: number, message: string): void {
    if (m.status !== 'active' || m.turn === this.me(m).seat) no('match/invalid', 'It’s your move.');
    if (this.o.now() - m.turnStartedAt < seconds * 1000) no(MATCH_ERROR_CODES.tooSoon, message);
  }

  private start(m: Match<S>): void {
    m.status = 'active';
    m.joinCode = null;
    m.turn = Math.floor(this.o.random() * m.seats);
    m.turnStartedAt = this.o.now();
    this.touch(m);
    this.othersPlay(m);
  }

  private pass(m: Match<S>): void {
    const active = m.players.filter((p) => p.status === 'joined').map((p) => p.seat);
    do m.turn = (m.turn + 1) % m.seats;
    while (!active.includes(m.turn));
    if (m.turn === this.me(m).seat) this.o.onChange();
  }

  private play(m: Match<S>, seat: number, move: Record<string, unknown>): void {
    let next: { state: S; again?: boolean };
    try {
      next = this.o.rules.apply(m.state, seat, move);
    } catch (error) {
      return no(MATCH_ERROR_CODES.illegalMove, (error as Error).message);
    }
    m.state = next.state;
    this.record(m, seat, move);
    const end = this.o.rules.outcome(m.state);
    if (end) {
      m.status = 'finished';
      m.winner = end.winner;
      this.o.onChange();
      return;
    }
    m.turnStartedAt = this.o.now();
    if (!next.again) this.pass(m);
    this.othersPlay(m);
  }

  private othersPlay(m: Match<S>): void {
    const version = m.version;
    if (m.away || m.turn === this.me(m).seat) return;
    this.o.later(() => {
      if (m.status === 'active' && m.version === version) this.play(m, m.turn, this.o.rules.choose(m.state, m.turn));
    }, this.o.delayMs);
  }

  private leave(m: Match<S>, who: Match<S>['players'][number], status: Status): void {
    who.status = status;
    const left = m.players.filter((p) => p.status === 'joined');
    if (left.length === 1) {
      m.status = 'finished';
      m.winner = left[0]!.seat;
    } else if (m.turn === who.seat) {
      this.pass(m);
    }
    this.touch(m);
    if (m.status === 'active') this.othersPlay(m);
  }

  private checkGame(payload: Record<string, unknown>): void {
    if (payload.game !== this.o.game) no(MATCH_ERROR_CODES.notAllowed, 'This game can’t use that multiplayer feature.');
  }

  private quick(payload: Record<string, unknown>): unknown {
    this.checkGame(payload);
    const m = this.add([], { seats: 2, lobby: true });
    m.matchmaking = true;
    this.fill(m);
    return this.view(m);
  }

  private create(payload: Record<string, unknown>): unknown {
    this.checkGame(payload);
    const seats = Number(payload.maxPlayers);
    if (seats < this.o.minSeats || seats > this.o.maxSeats) no('match/invalid', 'That game doesn’t seat that many.');
    const invitees = (payload.invitees as string[] | undefined) ?? [];
    const m = this.add([...FAKE_PEOPLE, ...STRANGERS].filter((p) => invitees.includes(p.uuid)), { seats, lobby: true });
    for (const p of m.players) if (p.person !== FAKE_ME) p.status = 'invited';
    if (payload.open) m.joinCode = 'RABB2T';
    this.fill(m);
    return this.view(m);
  }

  /** Whoever was asked accepts, and strangers take the empty seats. */
  private fill(m: Match<S>): void {
    this.o.later(() => {
      if (m.status !== 'lobby') return;
      for (const p of m.players) p.status = 'joined';
      for (let i = 0; m.players.length < m.seats; i++) m.players.push({ seat: m.players.length, person: STRANGERS[i]!, status: 'joined' });
      this.start(m);
    }, this.o.delayMs * 2);
  }

  private joinCode(code: string): unknown {
    if (code !== 'HOPS42') no(MATCH_ERROR_CODES.notFound, 'No table has that code.');
    const m = this.add([FAKE_PEOPLE[1]!], { mySeat: 1, lobby: true });
    this.start(m);
    return this.view(m);
  }

  private rematch(m: Match<S>, want: boolean): unknown {
    if (m.status !== 'finished' || m.seats !== 2) no('match/invalid', 'There’s no rematch for this game.');
    m.rematch.mine = want;
    if (want && m.rematch.theirs) m.rematch.next = this.add(this.others(m)).uuid;
    this.touch(m);
    const next = m.rematch.next ? this.matches.get(m.rematch.next)! : null;
    return { match: this.view(m), next: next && this.view(next) };
  }

  private message(m: Match<S>, c: Match<S>['chat'][number]): Record<string, unknown> {
    const isSelf = c.person === FAKE_ME;
    return {
      messageUuid: c.messageUuid, seat: m.players.find((p) => p.person === c.person)?.seat ?? null,
      uuid: c.person.uuid, username: c.person.username, avatar: null, kind: 'text', text: c.text,
      sentAt: new Date(c.at).toISOString(), isSelf, nonce: isSelf ? c.nonce : null,
    };
  }

  private series(m: Match<S>): { wins: number; losses: number; draws: number } {
    const out = { wins: 0, losses: 0, draws: 0 };
    const them = this.others(m)[0];
    for (const o of this.matches.values()) {
      if (o.status !== 'finished' || o.seats !== 2 || this.others(o)[0] !== them) continue;
      if (o.winner === null) out.draws++;
      else if (o.winner === this.me(o).seat) out.wins++;
      else out.losses++;
    }
    return out;
  }

  view(m: Match<S>): Record<string, unknown> {
    const me = this.me(m);
    const active = m.status === 'active';
    const { mine, theirs, next } = m.rematch;
    return {
      matchUuid: m.uuid, game: this.o.game, status: m.status, version: m.version, maxPlayers: m.seats,
      players: m.players.map((p) => ({
        seat: p.seat, uuid: p.person.uuid, username: p.person.username, avatar: null, status: p.status, score: 0, isSelf: p === me,
      })),
      turnSeat: active ? m.turn : null, turnDeadline: null,
      turnStartedAt: active ? new Date(m.turnStartedAt).toISOString() : null,
      winnerSeat: m.winner, mySeat: me.seat, mySeatStatus: me.status, isMyTurn: active && m.turn === me.seat,
      updatedAt: new Date(m.updatedAt).toISOString(), lastMove: m.history.at(-1) ?? null, recap: null,
      matchmaking: m.matchmaking, chatUnread: m.chat.length - m.chatSeen,
      joinCode: m.status === 'lobby' ? m.joinCode : null,
      view: m.status === 'lobby' ? {} : { ...this.o.rules.view(m.state, me.seat), history: m.history },
      rematch: m.status === 'finished' && m.seats === 2 ? { mine, theirs, nextMatchUuid: next, series: this.series(m) } : null,
    };
  }
}
