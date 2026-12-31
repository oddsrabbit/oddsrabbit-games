// Games against the computer. They never reach the match server: each is a
// list of moves kept in this browser, replayed with the game's own rules, and
// handed to the shared screens as the same MatchView a match with a person is.
// They work without an account and on hosts without the matches verbs.

import type { MatchSummary, MatchView } from '../sdk/sdk';
import type { ComputerPlayer } from './types';
import { COMPUTER_UUID } from './words';

interface Saved {
  uuid: string;
  level: string;
  /** The player's seat. Seat 0 moves first. */
  seat: number;
  moves: Record<string, unknown>[];
  /** What `rules.initial` was given. Missing in games saved before there was one. */
  seed?: number;
  /** Goes up on every change, a take-back included. */
  version: number;
  updatedAt: number;
  resigned?: boolean;
}

export interface LocalGames {
  has(uuid: string): boolean;
  /** Games still going, for the list. */
  list(): MatchSummary[];
  create(level: string): MatchView;
  /** The same level again, with the other player going first. */
  again(uuid: string): MatchView;
  get(uuid: string): MatchView;
  move(uuid: string, move: Record<string, unknown>): MatchView;
  resign(uuid: string): MatchView;
  canUndo(uuid: string): boolean;
  /** Back to the player's turn before their last move. */
  undo(uuid: string): MatchView;
  /** While watched, the computer takes its turns. */
  watch(uuid: string, onView: (view: MatchView) => void): () => void;
}

export interface LocalOptions {
  gameId: string;
  /** Where the games are kept. */
  key: string;
  /** Another key whose games move to this one: a guest's, once they sign in. */
  adopt?: string;
  me: { uuid: string; username: string; avatar: string | null } | null;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  thinkMs?: number;
  now?: () => number;
  random?: () => number;
}

const KEEP = 12;

export function createLocalGames(computer: ComputerPlayer, options: LocalOptions): LocalGames {
  const { rules } = computer;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const store = options.storage;
  const games = new Map<string, Saved>();

  const levelOf = (id: string) => computer.levels.find((l) => l.id === id) ?? computer.levels[0]!;

  type Position = { moves: Record<string, unknown>[]; state: ReturnType<typeof rules.initial>; turn: number; seats: number[] };
  /** Where each game had got to when last asked, so a new move doesn't play the whole game again. */
  const reached = new WeakMap<Saved, Position>();

  /** The position after the moves so far. Throws when one isn't legal. */
  function replay(g: Saved) {
    let at = reached.get(g);
    // Moves were taken back since: from the start.
    if (!at || at.moves.length > g.moves.length || at.moves.some((m, i) => m !== g.moves[i])) {
      at = { moves: [], state: rules.initial(2, g.seed), turn: 0, seats: [] };
    }
    let { state, turn } = at;
    const seats = [...at.seats];
    for (const move of g.moves.slice(at.moves.length)) {
      const next = rules.apply(state, turn, move);
      state = next.state;
      seats.push(turn);
      if (!next.again) turn = 1 - turn;
    }
    reached.set(g, { moves: [...g.moves], state, turn, seats });
    return { state, turn, seats, outcome: rules.outcome(state) };
  }

  const isOver = (g: Saved): boolean => !!g.resigned || !!replay(g).outcome;

  /** Whether it was kept. */
  function save(): boolean {
    const going = [...games.values()].filter((g) => !isOver(g)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, KEEP);
    try {
      store?.setItem(options.key, JSON.stringify(going));
      return true;
    } catch {
      // Storage is off or full: the game lasts as long as the page.
      return false;
    }
  }

  /** Reads the games under a key. Answers how many there were. */
  function load(key: string): number {
    const before = games.size;
    try {
      const saved: unknown = JSON.parse(store?.getItem(key) ?? '[]');
      for (const g of Array.isArray(saved) ? (saved as Saved[]) : []) {
        try {
          replay(g);
          games.set(g.uuid, g);
        } catch {
          // Saved under other rules, or damaged: drop it.
        }
      }
    } catch {
      // Nothing readable saved.
    }
    return games.size - before;
  }
  load(options.key);
  if (options.adopt && load(options.adopt) && save()) {
    try {
      store?.setItem(options.adopt, '[]');
    } catch {
      // Still there next time, under the same ids.
    }
  }

  const need = (uuid: string): Saved => {
    const g = games.get(uuid);
    if (!g) throw { code: 'match/not-found', message: 'That game isn’t on this device any more.' };
    return g;
  };
  const touch = (g: Saved): void => {
    g.version++;
    g.updatedAt = now();
    save();
  };

  function viewOf(g: Saved): MatchView {
    const { state, turn, seats, outcome } = replay(g);
    const over = !!g.resigned || !!outcome;
    const seat = (n: number) => ({
      seat: n,
      uuid: n === g.seat ? options.me?.uuid ?? 'me' : COMPUTER_UUID,
      username: n === g.seat ? options.me?.username ?? 'You' : `${levelOf(g.level).name} bot`,
      avatar: n === g.seat ? options.me?.avatar ?? null : null,
      status: n === g.seat && g.resigned ? ('resigned' as const) : ('joined' as const),
      score: 0,
      isSelf: n === g.seat,
    });
    const history = g.moves.map((move, ply) => ({ ply, seat: seats[ply]!, move, scoreDelta: 0 }));
    return {
      matchUuid: g.uuid, game: options.gameId, status: over ? 'finished' : 'active', version: g.version,
      maxPlayers: 2, players: [seat(0), seat(1)], turnSeat: over ? null : turn, turnDeadline: null,
      // Null, so nobody is offered a nudge or a claim against the computer.
      turnStartedAt: null,
      winnerSeat: g.resigned ? 1 - g.seat : outcome?.winner ?? null,
      mySeat: g.seat, mySeatStatus: g.resigned ? 'resigned' : 'joined', isMyTurn: !over && turn === g.seat,
      updatedAt: new Date(g.updatedAt).toISOString(), lastMove: history.at(-1) ?? null, recap: rules.recap?.(state) ?? null,
      matchmaking: false, chatUnread: 0, joinCode: null, rematch: null,
      view: { ...rules.view(state, g.seat), history },
    };
  }

  function add(level: string, seat: number): MatchView {
    const g: Saved = {
      uuid: `computer-${now().toString(36)}-${Math.floor(random() * 1e9).toString(36)}`,
      level, seat, moves: [], seed: Math.floor(random() * 2 ** 31), version: 1, updatedAt: now(),
    };
    games.set(g.uuid, g);
    save();
    return viewOf(g);
  }

  /** How many moves to drop to be back on the player's turn before their last move. */
  function undoTo(g: Saved): number | null {
    if (computer.undo === false) return null;
    const mine = replay(g).seats.lastIndexOf(g.seat);
    return mine === -1 || g.resigned ? null : mine;
  }

  let watched: { uuid: string; onView: (view: MatchView) => void } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function think(): void {
    clearTimeout(timer);
    const w = watched;
    const g = w && games.get(w.uuid);
    if (!w || !g || isOver(g) || replay(g).turn === g.seat) return;
    timer = setTimeout(() => {
      const { state, turn } = replay(g);
      g.moves.push(computer.choose(state, turn, g.level, random));
      touch(g);
      w.onView(viewOf(g));
      think();
    }, options.thinkMs ?? 650);
  }

  return {
    has: (uuid) => games.has(uuid),
    list: () => [...games.values()].filter((g) => !isOver(g)).map((g) => {
      const { view: _view, joinCode: _code, rematch: _rematch, ...summary } = viewOf(g);
      return summary;
    }),
    create: (level) => add(level, random() < 0.5 ? 0 : 1),
    again(uuid) {
      const g = need(uuid);
      return add(g.level, 1 - g.seat);
    },
    get: (uuid) => viewOf(need(uuid)),
    move(uuid, move) {
      const g = need(uuid);
      const { state, turn, outcome } = replay(g);
      if (outcome || g.resigned || turn !== g.seat) throw { code: 'match/not-your-turn', message: 'It isn’t your move.' };
      try {
        rules.apply(state, turn, move);
      } catch (error) {
        throw { code: 'match/illegal-move', message: (error as Error).message };
      }
      g.moves.push(move);
      touch(g);
      think();
      return viewOf(g);
    },
    resign(uuid) {
      const g = need(uuid);
      g.resigned = true;
      touch(g);
      clearTimeout(timer);
      return viewOf(g);
    },
    canUndo: (uuid) => {
      const g = games.get(uuid);
      return !!g && undoTo(g) !== null;
    },
    undo(uuid) {
      const g = need(uuid);
      const to = undoTo(g);
      if (to !== null) {
        clearTimeout(timer);
        g.moves.length = to;
        touch(g);
      }
      return viewOf(g);
    },
    watch(uuid, onView) {
      const mine = { uuid, onView };
      watched = mine;
      think();
      return () => {
        if (watched !== mine) return;
        watched = null;
        clearTimeout(timer);
      };
    },
  };
}
