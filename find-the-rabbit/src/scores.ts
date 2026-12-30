// The platform: today's row on the board, what's saved, and the boards
// themselves. Without a host the game plays the same, saved in this browser.
//
// A day is two writes to one row, both keepBest, as in rabbit-sudoku's race:
// the start (0), whose server time is when the clock began, then the finish.

import type { OddsRabbitSDK } from '../../src/sdk/sdk';
import type * as Shared from '../../src/ui/index';
import { STARTED, formatScore, parseDays, parseSearch, further, periodOf, placed, roundKey, scoreFor, type Outcome, type Row, type Search } from './daily';

/** window.OddsRabbitUI, from ../leaderboard-v1.js. */
type OddsRabbitUI = Pick<typeof Shared, 'openLeaderboardModal' | 'pinnedFromRank' | 'createSeasonTab' | 'formatPeriod'>;
type Tab = Parameters<OddsRabbitUI['openLeaderboardModal']>[0]['tabs'][number];

const OR = (): OddsRabbitSDK | undefined => (window as unknown as { OddsRabbit?: OddsRabbitSDK }).OddsRabbit;
const UI = (): OddsRabbitUI | undefined => (window as unknown as { OddsRabbitUI?: OddsRabbitUI }).OddsRabbitUI;
export const LANDING_URL = 'https://www.oddsrabbit.com/games/find-the-rabbit/';

export const has = (capability: string): boolean => {
  try {
    return !!OR()?.capabilities?.has(capability as never);
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------- saving

type Key = 'search' | 'days';
const GUEST = null;
const me = (): string | null => OR()?.user?.uuid ?? GUEST;
/** A copy for each account, and one for playing signed out, so players sharing a browser don't get each other's day. */
const localKey = (key: Key, owner: string | null): string => `find-the-rabbit:${owner ? `${owner}:` : ''}${key}`;
function readLocal(key: Key, owner: string | null): unknown {
  try {
    return JSON.parse(localStorage.getItem(localKey(key, owner)) ?? 'null');
  } catch {
    return null;
  }
}
function writeLocal(key: Key, text: string): void {
  try {
    localStorage.setItem(localKey(key, me()), text);
  } catch {
    // The platform's copy, then, or this visit only.
  }
}
export function save(key: Key, value: unknown): void {
  const text = JSON.stringify(value);
  writeLocal(key, text);
  if (signedIn()) void OR()!.storage.set(key, text).catch(() => undefined);
}
async function readBridge(key: Key): Promise<unknown> {
  try {
    return JSON.parse((await OR()!.storage.get(key)) ?? 'null');
  } catch {
    return null;
  }
}

export interface Saved { search: Search | null; days: number[] }
/** What this browser has, and with a player signed in, what the platform has. */
export async function load(): Promise<Saved> {
  const local = (owner: string | null): Saved => ({ search: parseSearch(readLocal('search', owner)), days: parseDays(readLocal('days', owner)) });
  try {
    await OR()?.whenReady?.();
  } catch {
    return local(GUEST);
  }
  const mine = local(me());
  if (!signedIn()) return mine;
  const [s, d] = await Promise.all([readBridge('search'), readBridge('days')]);
  return adoptGuest({ search: further(mine.search, parseSearch(s)), days: parseDays([...mine.days, ...parseDays(d)]) }, local(GUEST));
}
/**
 * What was played here signed out goes to whoever signs in next, once: signing
 * in isn't a second go at the day. Their own save of the same day comes first.
 */
function adoptGuest(own: Saved, guest: Saved): Saved {
  if (!guest.search && !guest.days.length) return own;
  const search = own.search && own.search.day === guest.search?.day ? own.search : further(own.search, guest.search);
  const days = parseDays([...own.days, ...guest.days]);
  // Only here: if the platform's copy couldn't be read, this mustn't write over it.
  if (search) writeLocal('search', JSON.stringify(search));
  writeLocal('days', JSON.stringify(days));
  try {
    for (const key of ['search', 'days'] as const) localStorage.removeItem(localKey(key, GUEST));
  } catch {
    // Taken again next time, to the same end.
  }
  return { search, days };
}

// ---------------------------------------------------------------- today's row

export const signedIn = (): boolean => !!OR()?.user;
/** Whether the day can go on the board. */
export const canRank = (): boolean => signedIn() && has('scores.submit');
export const canSignIn = (): boolean => !signedIn() && has('actions.requestSignIn');
export const signIn = (): void => void OR()?.actions.requestSignIn('Sign in to put your time on the leaderboard').catch(() => undefined);

const submit = (day: number, score: number, metadata: Record<string, unknown>): Promise<void> =>
  OR()!.scores.submit({ roundKey: roundKey(day), score, metadata, keepBest: true });

/** The server's clock starts here, so a ranked search can't begin offline. */
export const sendStart = (day: number): Promise<void> => submit(day, STARTED, { finished: false });
const sendFinish = (s: Search): Promise<void> => submit(s.day, scoreFor(s.seconds!), { finished: true, wrong: s.wrong });
/** What an error says about a finish: the server has one, or will never take this one. Null: send it again. */
export function outcomeOf(error: unknown): Outcome | null {
  const code = (error as { code?: string } | null)?.code ?? '';
  // An earlier try got there and only its answer was lost, or another device was first. Either way there's a time on the board.
  if (code === 'scores/already-submitted') return 'sent';
  return code.startsWith('scores/search-') || ['scores/round-closed', 'scores/unverifiable', 'scores/score-out-of-range'].includes(code) ? 'refused' : null;
}
/** Sends a finish now, and a few times over the next seconds. Null when it never got an answer. */
export async function deliver(s: Search, waits: readonly number[] = [0, 1500, 4000, 9000]): Promise<Outcome | null> {
  for (const wait of waits) {
    if (wait) await new Promise((ok) => setTimeout(ok, wait));
    try {
      await sendFinish(s);
      return 'sent';
    } catch (error) {
      const outcome = outcomeOf(error);
      if (outcome) return outcome;
    }
  }
  return null;
}

/** The server's times are UTC and don't say so (`2026-12-30 11:59:00`), which would be read as the player's own. */
export const serverTime = (text: string): number => Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text) ? `${text.replace(' ', 'T')}Z` : text);

export interface Place { rank: number; total: number; score: number; startedAt: number }
/** The player's own row, wherever they played it. Null with no row, or when it can't be read. */
export async function placeOn(day: number): Promise<Place | null> {
  if (!signedIn() || !has('scores.rank')) return null;
  try {
    const mine = await OR()!.scores.rank({ roundKey: roundKey(day), order: 'top' });
    return mine && { rank: mine.rank, total: mine.total, score: mine.entry.score, startedAt: serverTime(mine.entry.createdAt) };
  } catch {
    return null;
  }
}

/** A line about how today is going for others, or '' when there's nothing to say. */
export async function othersToday(day: number): Promise<string> {
  const key = roundKey(day);
  try {
    if (signedIn() && has('scores.friends')) {
      const best = (await OR()!.scores.friends({ roundKey: key })).filter((r) => r.score > STARTED && r.uuid !== OR()!.user?.uuid).sort((a, b) => b.score - a.score)[0];
      if (best) return `Fastest friend: @${best.username}, ${formatScore(best.score)}`;
    }
    if (has('scores.distribution')) {
      const n = (await OR()!.scores.distribution({ roundKey: key })).reduce((sum, d) => sum + (d.score > STARTED ? d.count : 0), 0);
      return n === 0 ? 'Nobody has found all five yet today' : `${n.toLocaleString()} ${n === 1 ? 'person has' : 'people have'} found all five today`;
    }
  } catch {
    // Nothing to say, then.
  }
  return '';
}

/** Today's finishers, for the finish screen. `score` is the player's own, for a board that doesn't reach them. */
export async function rowsToday(day: number, score: number): Promise<{ everyone: Row[]; friends: Row[] }> {
  const key = roundKey(day);
  const me = OR()!.user;
  const row = (r: { uuid: string; username: string; avatar: string | null; score: number }) =>
    ({ name: r.username, avatar: r.avatar, score: r.score, me: !!me && r.uuid === me.uuid });
  const mine = me && { name: me.username, avatar: me.avatar ?? null, score, me: true };
  const [top, friends, place] = await Promise.all([
    OR()!.scores.top({ roundKey: key, order: 'top', limit: 100 }),
    me && has('scores.friends') ? OR()!.scores.friends({ roundKey: key }).catch(() => []) : [],
    placeOn(day),
  ]);
  const everyone = placed(top.map(row));
  // Past the hundred the board reads: their real place, after the leaders.
  if (mine && place && place.score > STARTED && !everyone.some((r) => r.me)) everyone.push({ ...mine, place: place.rank });
  const others = friends.map(row).filter((r) => !r.me && r.score > STARTED);
  return { everyone, friends: others.length && mine ? placed([...others, mine]) : [] };
}

// ---------------------------------------------------------------- the boards

export const boardsReady = (): boolean => !!UI() && has('scores.top');
export function openBoards(day: number): void {
  const or = OR();
  const ui = UI();
  if (!or || !ui) return;
  const key = roundKey(day);
  const finished = (row: { score: number }): boolean => row.score > STARTED;
  const shared = { formatValue: (row: { score: number }) => formatScore(row.score), ranked: finished };
  const tabs: Tab[] = [{
    ...shared, id: 'today', label: 'Today',
    emptyText: 'Nobody has finished today’s search yet. Be the first!',
    load: () => or.scores.top({ roundKey: key, order: 'top', limit: 100 }),
    ...(has('scores.rank') ? { loadPinned: () => or.scores.rank({ roundKey: key, order: 'top' }).then(ui.pinnedFromRank).then((p) => (p && finished(p.row) ? p : null)) } : {}),
  } as Tab];
  if (signedIn() && has('scores.friends')) {
    tabs.push({ ...shared, id: 'friends', label: 'Friends', emptyText: 'None of the people you follow have played today.', load: () => or.scores.friends({ roundKey: key }) } as Tab);
  }
  if (has('scores.season')) {
    const period = periodOf(day);
    tabs.push(ui.createSeasonTab({
      load: () => or.scores.season({ period, limit: 100 }),
      ...(has('scores.seasonRank') ? { loadRank: () => or.scores.seasonRank({ period }) } : {}),
      // Beside a five-figure total, the average leaves no room for the name on a phone.
      showAverage: false,
      emptyText: `No finished searches in ${ui.formatPeriod(period)} yet.`,
    }));
  }
  ui.openLeaderboardModal({ title: 'Leaderboard', viewerUuid: or.user?.uuid ?? null, tabs });
}

// ---------------------------------------------------------------- the device

export const haptic = (type: 'light' | 'success' | 'error'): void => {
  if (has('actions.haptic')) void OR()?.actions.haptic(type as never).catch(() => undefined);
};
export const canShareNatively = (): boolean => ('ontouchstart' in window || navigator.maxTouchPoints > 0) && has('actions.share');
export const shareNatively = (text: string): Promise<unknown> => OR()!.actions.share({ title: 'Find the Rabbit', text } as never);
