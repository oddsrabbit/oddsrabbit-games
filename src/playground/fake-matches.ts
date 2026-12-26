/**
 * The playground's stand-in for the match server, for games approved with
 * `bridge:matches`: `open` matches, where the server keeps the turns and the
 * moves and the game keeps the rules.
 *
 * Every player is real here. The playground can't know a game's rules, so
 * nobody moves by themselves: the developer opens a second tab as another
 * player. So each request names its `viewer`, and the whole state is plain JSON
 * that two tabs can share.
 *
 * Pure, like FakePlatform: no DOM, no storage, no clock but the one passed in.
 * The limits mirror the server's; when one changes there, change it here.
 */

import {
  MATCH_CLAIM_AFTER_SECONDS,
  MATCH_ERROR_CODES,
  MATCH_NUDGE_AFTER_SECONDS,
  MATCH_OPEN_DATA_MAX_BYTES,
  MATCH_OPEN_GAME,
  type MatchPlayerStatus,
  type MatchStatus,
} from '../schemas/messages';
import type { Person } from './fake-platform';

const MAX_MOVES = 500;
const MAX_LOG_BYTES = 128 * 1024;
const MAX_OPEN_TABLES = 10;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** What a game with the scope may call. The server refuses it the rest. */
export const OPEN_MATCH_VERBS = [
  'create', 'join', 'list', 'get', 'move', 'resign', 'nudge', 'claim', 'quick', 'rematch', 'invite', 'openChat',
].map((verb) => `matches.${verb}`);

export interface OpenSeat {
  seat: number;
  person: Person;
  status: MatchPlayerStatus;
  nudgedAt: number;
  rematch: boolean;
}

export interface OpenMatch {
  uuid: string;
  status: MatchStatus;
  version: number;
  maxPlayers: number;
  creator: string;
  joinCode: string | null;
  matchmaking: boolean;
  seats: OpenSeat[];
  seed: number;
  turn: number | null;
  turnStartedAt: number;
  updatedAt: number;
  winner: number | null;
  history: { ply: number; seat: number; move: Record<string, unknown>; scoreDelta: number }[];
  nextMatch: string | null;
}

export interface MatchesState {
  matches: OpenMatch[];
}

type Payload = Record<string, unknown>;

function no(code: string, message: string): never {
  throw { code, message };
}

const bytes = (text: string): number => new TextEncoder().encode(text).length;

/** A wait as the server words it, rounded up. */
function inWords(seconds: number): string {
  const [size, unit] = seconds < 3600 ? [60, 'minute'] as const : seconds < 86_400 ? [3600, 'hour'] as const : [86_400, 'day'] as const;
  const n = Math.ceil(seconds / size);
  if (unit === 'hour' && n === 24) return '1 day';
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export class FakeOpenMatches {
  constructor(
    public state: MatchesState = { matches: [] },
    private readonly now: () => number = Date.now,
    private readonly uuid: () => string = () => crypto.randomUUID(),
    private readonly random: () => number = Math.random
  ) {}

  /** Answer one `matches.*` request as `viewer`, or throw the server's `{ code, message }`. */
  handle(viewer: Person, type: string, payload: Payload = {}): unknown {
    const verb = type.replace('matches.', '');
    switch (verb) {
      case 'create':
        return this.create(viewer, payload);
      case 'quick':
        return this.quick(viewer, payload);
      case 'list':
        return this.list(viewer, payload);
      case 'join':
        return this.join(viewer, payload);
    }
    const m = this.seated(viewer, payload.matchUuid);
    const me = this.seatOf(m, viewer)!;
    switch (verb) {
      case 'get':
        return payload.ifVersion === m.version ? { unchanged: true } : this.view(m, viewer);
      case 'move':
        return this.move(m, me, payload);
      case 'resign':
        return this.resign(m, me, payload.onlyIfLobby === true);
      case 'nudge':
        this.requireWait(m, me, 'nudge');
        me.nudgedAt = this.now();
        return { nudgedAt: this.iso(me.nudgedAt) };
      case 'claim': {
        this.requireWait(m, me, 'claim');
        const idle = m.seats.find((s) => s.seat === m.turn)!;
        this.record(m, idle.seat, { type: 'claim', claimedBy: me.seat });
        if (this.active(m).length <= 2) this.finish(m, null);
        else this.leave(m, idle, 'forfeited');
        return this.view(m, viewer);
      }
      case 'rematch':
        return this.rematch(m, me, payload.want !== false);
    }
    return no(MATCH_ERROR_CODES.notAllowed, 'This game can’t use that multiplayer feature.');
  }

  /** The invite window: a table for `seats`, with these people asked and a code for the rest. */
  invite(viewer: Person, people: readonly Person[], seats: number): OpenMatch {
    this.checkTables(viewer);
    return this.table(viewer, seats, people);
  }

  /** A match's viewpoint, as the server would send it to `viewer`'s game. */
  view(m: OpenMatch, viewer: Person): Payload {
    const { history, seed, maxPlayers } = m;
    return {
      ...this.summary(m, viewer),
      joinCode: m.status === 'lobby' ? m.joinCode : null,
      // Empty until it starts, so also for a table that closed first.
      view: seed ? { seats: maxPlayers, seed, history } : {},
      rematch: this.rematchOf(m, viewer),
    };
  }

  find(uuid: string): OpenMatch | undefined {
    return this.state.matches.find((m) => m.uuid === uuid);
  }

  seatOf(m: OpenMatch, viewer: Person): OpenSeat | undefined {
    return m.seats.find((s) => s.person.uuid === viewer.uuid);
  }

  /** As if the player on turn had been given it this much earlier. */
  age(m: OpenMatch, ms: number): void {
    m.turnStartedAt -= ms;
    m.updatedAt -= ms;
    for (const s of m.seats) s.nudgedAt -= ms;
    m.version++;
  }

  // ---- reading

  private iso(ms: number): string {
    return new Date(ms).toISOString();
  }

  private seated(viewer: Person, uuid: unknown): OpenMatch {
    const m = this.find(String(uuid));
    if (!m || !this.seatOf(m, viewer)) return no(MATCH_ERROR_CODES.notFound, 'No such match.');
    return m;
  }

  private active(m: OpenMatch): number[] {
    return m.seats.filter((s) => s.status === 'joined').map((s) => s.seat);
  }

  private summary(m: OpenMatch, viewer: Person): Payload {
    const me = this.seatOf(m, viewer)!;
    const playing = m.status === 'active';
    return {
      matchUuid: m.uuid,
      game: MATCH_OPEN_GAME,
      status: m.status,
      version: m.version,
      maxPlayers: m.maxPlayers,
      players: [...m.seats]
        .sort((a, b) => a.seat - b.seat)
        .map((s) => ({
          seat: s.seat,
          // Someone asked who hasn't answered is a seat, not a person.
          ...(s.status === 'invited' && s !== me
            ? { uuid: `00000000-0000-4000-8000-${String(s.seat).padStart(12, '0')}`, username: 'Invited player', avatar: null }
            : { uuid: s.person.uuid, username: s.person.username, avatar: s.person.avatar }),
          status: s.status,
          score: 0,
          isSelf: s === me,
        })),
      turnSeat: playing ? m.turn : null,
      turnDeadline: null,
      turnStartedAt: playing ? this.iso(m.turnStartedAt) : null,
      winnerSeat: m.winner,
      mySeat: me.seat,
      mySeatStatus: me.status,
      isMyTurn: playing && m.turn === me.seat,
      updatedAt: this.iso(m.updatedAt),
      lastMove: m.history.at(-1) ?? null,
      recap: null,
      matchmaking: m.matchmaking,
      chatUnread: 0,
    };
  }

  private list(viewer: Person, payload: Payload): Payload[] {
    const over = ['finished', 'abandoned'];
    return this.state.matches
      .filter((m) => this.seatOf(m, viewer))
      .filter((m) => payload.status === 'all' || (payload.status === 'finished') === over.includes(m.status))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, Number(payload.limit ?? 20))
      .map((m) => this.summary(m, viewer));
  }

  private rematchOf(m: OpenMatch, viewer: Person): Payload | null {
    if (!this.canRematch(m)) return null;
    const me = this.seatOf(m, viewer)!;
    const them = m.seats.find((s) => s !== me)!;
    const series = { wins: 0, losses: 0, draws: 0 };
    for (const o of this.state.matches) {
      const mine = this.seatOf(o, viewer);
      if (o.status !== 'finished' || o.maxPlayers !== 2 || !mine || !this.seatOf(o, them.person)) continue;
      if (o.winner === null) series.draws++;
      else if (o.winner === mine.seat) series.wins++;
      else series.losses++;
    }
    return {
      mine: !m.nextMatch && me.rematch,
      theirs: !m.nextMatch && them.rematch,
      nextMatchUuid: m.nextMatch,
      series,
    };
  }

  private canRematch(m: OpenMatch): boolean {
    return m.status === 'finished' && m.maxPlayers === 2 && m.seats.length === 2;
  }

  // ---- starting

  private checkGame(payload: Payload): void {
    if (payload.game !== MATCH_OPEN_GAME) {
      no(MATCH_ERROR_CODES.notAllowed, `This game can only open "${MATCH_OPEN_GAME}" matches.`);
    }
  }

  private checkTables(viewer: Person): void {
    const open = this.state.matches.filter((m) => m.status === 'lobby' && m.creator === viewer.uuid).length;
    if (open >= MAX_OPEN_TABLES) {
      no(MATCH_ERROR_CODES.tooManyTables, 'You have a lot of games waiting for players. Close one first.');
    }
  }

  private table(creator: Person, maxPlayers: number, invited: readonly Person[] = []): OpenMatch {
    const m: OpenMatch = {
      uuid: this.uuid(),
      status: 'lobby',
      version: 1,
      maxPlayers,
      creator: creator.uuid,
      joinCode: null,
      matchmaking: false,
      seats: [],
      seed: 0,
      turn: null,
      turnStartedAt: this.now(),
      updatedAt: this.now(),
      winner: null,
      history: [],
      nextMatch: null,
    };
    this.sit(m, creator);
    for (const person of invited) this.sit(m, person, 'invited');
    if (m.seats.length < maxPlayers) {
      m.joinCode = Array.from({ length: 6 }, () => CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)]).join('');
    }
    this.state.matches.push(m);
    return m;
  }

  private sit(m: OpenMatch, person: Person, status: MatchPlayerStatus = 'joined'): void {
    let seat = 0;
    while (m.seats.some((s) => s.seat === seat)) seat++;
    m.seats.push({ seat, person: { ...person }, status, nudgedAt: 0, rematch: false });
  }

  private create(viewer: Person, payload: Payload): Payload {
    this.checkGame(payload);
    if (Array.isArray(payload.invitees) && payload.invitees.length) {
      no(MATCH_ERROR_CODES.notAllowed, 'Invite people with matches.invite.');
    }
    if (payload.open !== true) no('match/invalid', 'The table has empty seats and no join code; open it.');
    this.checkTables(viewer);
    return this.view(this.table(viewer, Number(payload.maxPlayers)), viewer);
  }

  private quick(viewer: Person, payload: Payload): Payload {
    this.checkGame(payload);
    const waiting = this.state.matches.filter((m) => m.status === 'lobby' && m.matchmaking);
    const theirs = waiting.find((m) => m.creator !== viewer.uuid);
    if (theirs) {
      this.sit(theirs, viewer);
      this.startIfReady(theirs);
      return this.view(theirs, viewer);
    }
    const mine = waiting[0] ?? this.table(viewer, 2);
    mine.matchmaking = true;
    mine.joinCode = null;
    return this.view(mine, viewer);
  }

  private join(viewer: Person, payload: Payload): Payload {
    const m = payload.joinCode
      ? this.state.matches.find((x) => x.status === 'lobby' && x.joinCode === payload.joinCode)
      : this.find(String(payload.matchUuid));
    if (!m) return no(MATCH_ERROR_CODES.notFound, 'No such match.');
    const me = this.seatOf(m, viewer);
    if (me) {
      if (m.status === 'lobby' && me.status === 'invited') {
        me.status = 'joined';
        this.startIfReady(m);
      }
    } else {
      if (m.status !== 'lobby') no(MATCH_ERROR_CODES.full, 'This match has already started.');
      if (!m.joinCode) no(MATCH_ERROR_CODES.notFound, 'No such match.');
      if (m.seats.length >= m.maxPlayers) no(MATCH_ERROR_CODES.full, 'The table is full.');
      this.sit(m, viewer);
      this.startIfReady(m);
    }
    return this.view(m, viewer);
  }

  private startIfReady(m: OpenMatch): void {
    if (this.active(m).length === m.maxPlayers) {
      m.status = 'active';
      m.joinCode = null;
      m.seed = 1 + Math.floor(this.random() * 2147483646);
      m.turn = Math.floor(this.random() * m.maxPlayers);
      m.turnStartedAt = this.now();
    }
    this.touch(m);
  }

  // ---- playing

  private touch(m: OpenMatch): void {
    m.version++;
    m.updatedAt = this.now();
  }

  private record(m: OpenMatch, seat: number, move: Payload): void {
    m.history.push({ ply: m.history.length, seat, move, scoreDelta: 0 });
  }

  private finish(m: OpenMatch, winner: number | null): void {
    m.status = 'finished';
    m.winner = winner;
    m.turn = null;
    this.touch(m);
  }

  private passTurn(m: OpenMatch): void {
    const active = this.active(m);
    do m.turn = (m.turn! + 1) % m.maxPlayers;
    while (!active.includes(m.turn));
    m.turnStartedAt = this.now();
  }

  private move(m: OpenMatch, me: OpenSeat, payload: Payload): Payload {
    if (m.status !== 'active' || m.turn !== me.seat || me.status !== 'joined') {
      no(MATCH_ERROR_CODES.notYourTurn, 'It is not your turn.');
    }
    if (payload.version !== m.version) {
      no(MATCH_ERROR_CODES.versionConflict, 'The match has changed since you last looked.');
    }
    const move = payload.move as Payload;
    const illegal = (message: string): never => no(MATCH_ERROR_CODES.illegalMove, message);
    if (Object.keys(move).some((k) => !['data', 'next', 'end'].includes(k))) illegal('A move is { data, next, end }.');
    const data = move.data ?? '';
    if (typeof data !== 'string' || bytes(data) > MATCH_OPEN_DATA_MAX_BYTES) {
      return illegal(`data must be text, at most ${MATCH_OPEN_DATA_MAX_BYTES} bytes.`);
    }
    if (move.next != null && move.next !== 'again') illegal("next can only be 'again'.");
    const end = move.end as { winner?: unknown } | null | undefined;
    if (end != null) {
      const winner = end.winner;
      if (Object.keys(end).join() !== 'winner' || (winner !== null && !this.active(m).includes(winner as number))) {
        illegal('end must be { winner }: a seat still playing, or null for a draw.');
      }
    }
    this.record(m, me.seat, move);
    const log = m.history.reduce((sum, h) => sum + bytes(String(h.move.data ?? '')), 0);
    if (end != null) this.finish(m, end.winner as number | null);
    else if (m.history.length >= MAX_MOVES || log >= MAX_LOG_BYTES) this.finish(m, null);
    else {
      if (move.next === 'again') m.turnStartedAt = this.now();
      else this.passTurn(m);
      this.touch(m);
    }
    return this.view(m, me.person);
  }

  private requireWait(m: OpenMatch, me: OpenSeat, verb: 'nudge' | 'claim'): void {
    if (m.status !== 'active' || me.status !== 'joined') no('match/invalid', 'This game is not in play.');
    if (m.turn === me.seat) no('match/invalid', 'It’s your move.');
    const after = (verb === 'nudge' ? MATCH_NUDGE_AFTER_SECONDS : MATCH_CLAIM_AFTER_SECONDS) * 1000;
    const since = verb === 'nudge' ? Math.max(m.turnStartedAt, me.nudgedAt) : m.turnStartedAt;
    const wait = Math.ceil((since + after - this.now()) / 1000);
    if (wait > 0) {
      const what = verb === 'claim' ? 'end this game' : me.nudgedAt >= m.turnStartedAt ? 'nudge again' : 'nudge';
      no(MATCH_ERROR_CODES.tooSoon, `You can ${what} in ${inWords(wait)}.`);
    }
  }

  private leave(m: OpenMatch, who: OpenSeat, status: MatchPlayerStatus): void {
    who.status = status;
    const left = this.active(m);
    if (left.length <= 1) {
      this.finish(m, left[0] ?? null);
      return;
    }
    if (m.turn === who.seat) this.passTurn(m);
    this.touch(m);
  }

  private resign(m: OpenMatch, me: OpenSeat, onlyIfLobby: boolean): Payload {
    if (m.status === 'active' && !onlyIfLobby && me.status === 'joined') {
      this.leave(m, me, 'resigned');
    } else if (m.status === 'lobby') {
      if (m.creator !== me.person.uuid && m.joinCode) {
        // An open table keeps the seat for the next person with the code.
        const before = this.view(m, me.person);
        m.seats = m.seats.filter((s) => s !== me);
        this.touch(m);
        return before;
      }
      m.status = 'abandoned';
      m.joinCode = null;
      this.touch(m);
    }
    return this.view(m, me.person);
  }

  private rematch(m: OpenMatch, me: OpenSeat, want: boolean): Payload {
    if (!this.canRematch(m)) no('match/invalid', 'Only a finished two-player game can be played again.');
    const them = m.seats.find((s) => s !== me)!;
    if (!m.nextMatch) {
      me.rematch = want;
      if (want && them.rematch) {
        const next = this.table(me.person, 2, [them.person]);
        next.seats[1]!.status = 'joined';
        this.startIfReady(next);
        m.nextMatch = next.uuid;
      }
      m.version++;
    }
    const next = m.nextMatch ? this.find(m.nextMatch) : undefined;
    return { match: this.view(m, me.person), next: next ? this.view(next, me.person) : null };
  }
}
