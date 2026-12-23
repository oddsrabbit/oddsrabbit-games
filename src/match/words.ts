// What a match says about itself, with no DOM: who's in it, whose turn it is,
// how long they've been, and what a pasted invite means.

import type { InvitablePlayer, MatchPlayer, MatchView } from '../sdk/sdk';
import type { AnyMatch } from './types';

/** The server's own limits (MatchStallPolicy). It has the last word. */
export const NUDGE_AFTER_MS = 24 * 3600 * 1000;
export const CLAIM_AFTER_MS = 14 * 24 * 3600 * 1000;

export const meIn = (m: AnyMatch): MatchPlayer | null => m.players.find((p) => p.isSelf) ?? null;
export const opponentsOf = (m: AnyMatch): MatchPlayer[] => m.players.filter((p) => !p.isSelf);
export const playerAt = (m: AnyMatch, seat: number | null): MatchPlayer | null =>
  m.players.find((p) => p.seat === seat) ?? null;
export const hostOf = (m: AnyMatch): MatchPlayer | null => playerAt(m, 0);
/** The computer's seat in a game on this device (computer.ts). It has a name, not a username. */
export const COMPUTER_UUID = 'computer';
export const at = (p: { username: string; uuid?: string } | null | undefined, otherwise = 'Someone'): string =>
  p ? (p.uuid === COMPUTER_UUID ? p.username : `@${p.username}`) : otherwise;
export const nameOf = (p: MatchPlayer | null): string => (p?.isSelf ? 'You' : at(p));
export const activeCount = (m: AnyMatch): number => m.players.filter((p) => p.status === 'joined').length;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A challenge waiting on this player: accept is `join`, decline is `resign`. */
export function isChallenge(m: AnyMatch): boolean {
  if (m.status !== 'lobby') return false;
  return (m.mySeatStatus ?? meIn(m)?.status) === 'invited';
}

/** Resigned or timed out of a table that plays on without them. */
export function isOut(m: AnyMatch): boolean {
  const status = meIn(m)?.status;
  return status === 'resigned' || status === 'forfeited';
}

export const isDone = (m: AnyMatch): boolean => m.status === 'finished' || m.status === 'abandoned' || isOut(m);
export const isMine = (m: AnyMatch): boolean => m.status === 'active' && m.isMyTurn && !isOut(m);

export function invitedOthers(m: AnyMatch): MatchPlayer[] {
  return m.players.filter((p) => !p.isSelf && p.status === 'invited');
}

/** Seats still to fill or accept: an invited seat is held, not taken. */
export const seatsMissing = (m: AnyMatch): number => Math.max(0, m.maxPlayers - activeCount(m));

/** The player this one is waiting for, or null when they aren't waiting. */
export function waitingOn(m: AnyMatch): MatchPlayer | null {
  if (m.status !== 'active' || m.isMyTurn || isOut(m) || !meIn(m)) return null;
  return playerAt(m, m.turnSeat);
}

export function waitedMs(m: AnyMatch, now = Date.now()): number | null {
  if (!waitingOn(m) || !m.turnStartedAt) return null;
  const ms = now - Date.parse(m.turnStartedAt);
  return Number.isNaN(ms) ? null : ms;
}

export function daysText(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  if (days >= 1) return days === 1 ? 'a day' : `${days} days`;
  const hours = Math.max(1, Math.floor(ms / 3_600_000));
  return hours === 1 ? 'an hour' : `${hours} hours`;
}

/** "now", "12m", "5h", "3d", then a date. `spoken` says it in words, for aria-labels. */
export function ago(iso: string | null, spoken = false, now = Date.now()): string {
  const ms = iso ? now - Date.parse(iso) : NaN;
  if (!iso || Number.isNaN(ms)) return '';
  const say = (n: number, unit: string): string => (spoken ? `${plural(n, unit)} ago` : `${n}${unit.charAt(0)}`);
  if (ms < 60_000) return spoken ? 'just now' : 'now';
  if (ms < 3_600_000) return say(Math.floor(ms / 60_000), 'minute');
  if (ms < 86_400_000) return say(Math.floor(ms / 3_600_000), 'hour');
  if (ms < 7 * 86_400_000) return say(Math.floor(ms / 86_400_000), 'day');
  const date = new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return spoken ? `on ${date}` : date;
}

export const byNewest = (a: AnyMatch, b: AnyMatch): number =>
  (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);

export function opponentNames(m: AnyMatch): string {
  const names = opponentsOf(m).map((p) => at(p)).join(', ');
  return names || (m.matchmaking ? 'Quick match' : 'Open table');
}

export type Result = 'won' | 'lost' | 'draw' | 'resigned' | 'closed';
export function resultOf(m: AnyMatch): Result {
  const me = meIn(m);
  if (m.status === 'abandoned') return 'closed';
  if (me?.status === 'resigned' && m.winnerSeat !== me.seat) return 'resigned';
  if (m.status === 'finished' && m.winnerSeat === null) return 'draw';
  return me && m.winnerSeat === me.seat ? 'won' : 'lost';
}

/** "Record 5–2–1", over the finished games given. Null before a first one. */
export function recordOf(rows: readonly AnyMatch[]): { won: number; lost: number; drawn: number } | null {
  const out = { won: 0, lost: 0, drawn: 0 };
  for (const m of rows) {
    if (m.status !== 'finished' || !meIn(m)) continue;
    const r = resultOf(m);
    if (r === 'won') out.won++;
    else if (r === 'draw') out.drawn++;
    else out.lost++;
  }
  return out.won + out.lost + out.drawn ? out : null;
}

/** "you lead 2–1", from the head-to-head. Null after a first game. */
export function seriesText(view: MatchView): string | null {
  const s = view.rematch?.series;
  if (!s || s.wins + s.losses + s.draws <= 1) return null;
  const line =
    s.wins > s.losses ? `you lead ${s.wins}–${s.losses}`
    : s.losses > s.wins ? `they lead ${s.losses}–${s.wins}`
    : `level at ${s.wins}–${s.losses}`;
  return s.draws ? `${line} · ${plural(s.draws, 'draw')}` : line;
}

/**
 * People paste the bare code, the invite link, or the whole share message. The
 * link's `code=` wins, then "code ABC123", then the text as a bare code. Null
 * when none of them is a code.
 */
export function parseJoinCode(raw: string): string | null {
  const text = raw.trim();
  const found =
    /[?&]code=([A-Za-z0-9]{6})(?![A-Za-z0-9])/.exec(text) ??
    /\bcode:?\s+([A-Za-z0-9]{6})(?![A-Za-z0-9])/i.exec(text);
  const code = (found?.[1] ?? text.replace(/[\s-]/g, '')).toUpperCase();
  return /^[A-Z0-9]{6}$/.test(code) ? code : null;
}

const RELATION_RANK: Record<string, number> = { mutual: 0, follower: 1, following: 2, none: 3 };
/** Mutuals, then followers, then people you follow; by name within each. */
export function byRelationThenName(a: InvitablePlayer, b: InvitablePlayer): number {
  const rank = (RELATION_RANK[a.relation] ?? 9) - (RELATION_RANK[b.relation] ?? 9);
  return rank || (a.username.toLowerCase() < b.username.toLowerCase() ? -1 : 1);
}

// Hosts differ in how much of a rejection survives the bridge. When the text
// says nothing specific, the code is the only thing that does.
const GENERIC_ERROR = /^(match|bridge)?\s*operation failed\.?$|^(request|operation) failed\.?$|^error\.?$/i;

export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
}

export function errorText(error: unknown, fallback: string): string {
  const raw = (error as { message?: unknown } | null)?.message;
  const message = typeof raw === 'string' ? raw.trim() : '';
  const code = errorCode(error);
  if (message && (!GENERIC_ERROR.test(message) || !code)) return message;
  return code ? `${message || fallback} (${code})` : fallback;
}
