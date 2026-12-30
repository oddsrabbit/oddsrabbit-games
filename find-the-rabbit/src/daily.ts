// Today's search: five crowds, the same for everyone, against a clock that
// starts once and doesn't stop. No screen and no network in here.
//
// The server knows the round as `puzzle-N` on the calendar below
// (DailyGameRegistry in the web repo), and times each finish from the start
// row itself (AppScoreVerifier::verifyRabbitSearch). Change EPOCH, CROWDS,
// CHEER_MS or the score here and those have to change with it.

import { CHEER_MS, RUN_ON_MS, WRONG_SECONDS, deal, type Random, type Round } from './rules';

/** `puzzle-0` is this UTC day; it shows as #1. */
export const EPOCH = '2026-12-30';
const EPOCH_MS = Date.parse(`${EPOCH}T00:00:00Z`);
const DAY_MS = 86_400_000;

export const dayAt = (ms: number): number => Math.floor((ms - EPOCH_MS) / DAY_MS);
export const nextDayAt = (day: number): number => EPOCH_MS + (day + 1) * DAY_MS;
export const roundKey = (day: number): string => `puzzle-${day}`;
export const numberOf = (day: number): number => day + 1;
/** `YYYY-MM`, the season a day counts toward. */
export const periodOf = (day: number): string => new Date(EPOCH_MS + day * DAY_MS).toISOString().slice(0, 7);
export const dateOf = (day: number): string =>
  new Date(EPOCH_MS + day * DAY_MS).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** How hard each crowd is (`plan` in rules.ts). 13 is an all-rabbit one. */
export const CROWDS = [2, 5, 8, 11, 13] as const;

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
/** mulberry32, as in the other daily games. */
function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Which third of the screen each rabbit hides in: every third at least once a
 * day and none more than twice, in any order. Left to chance, some days had
 * nearly all five at the top.
 */
function thirdsOf(day: number): number[] {
  const random = seeded(hash(`find-the-rabbit:${day}:thirds`));
  const once = Math.floor(random() * 3);
  const list = [0, 0, 1, 1, 2, 2];
  list.splice(list.indexOf(once), 1);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/**
 * The day's crowds. ⚠️ Any change to how `deal` uses its random numbers deals a
 * live day again for whoever loads the new version. `daily.test.ts` pins one.
 */
export function dealDay(day: number): Round[] {
  const out: Round[] = [];
  const thirds = thirdsOf(day);
  CROWDS.forEach((round, i) => out.push(deal(round, seeded(hash(`find-the-rabbit:${day}:${i}`)), out[i - 1]?.name, thirds[i])));
  return out;
}

// ---------------------------------------------------------------- the score

export const MAX_TIME = 600;
/** Quicker than anyone could be: the server refuses it. */
export const MIN_TIME = 5;
/** A day begun and not finished, as a row on the board. */
export const STARTED = 0;

/**
 * Points for a time in seconds: 5,000 for a minute, more for less. Only the
 * time decides it, so the fastest wins the day, and it spreads wide enough for
 * a month of days to add up.
 */
export const scoreFor = (seconds: number): number => Math.round(600_000 / (60 + Math.min(MAX_TIME, Math.max(0, seconds))));
/** The time back from a score, to a tenth. */
export const timeOf = (score: number): number => Math.max(0, Math.round((600_000 / score - 60) * 10) / 10);

/** `41.2s`, `1:04.2`. */
export function formatTime(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  if (tenths < 600) return `${(tenths / 10).toFixed(1)}s`;
  const rest = tenths % 600;
  return `${Math.floor(tenths / 600)}:${rest < 100 ? '0' : ''}${(rest / 10).toFixed(1)}`;
}
/** A row on a board as the players read it. */
export const formatScore = (score: number): string => (score > STARTED ? formatTime(timeOf(score)) : 'Still searching');

// ---------------------------------------------------------------- a day under way

export interface Search {
  day: number;
  /** When the crowd being searched came in. Real time: closing the game doesn't stop it. */
  crowdAt: number;
  /** Seconds each crowd so far took. Its length is the crowd being searched. */
  times: number[];
  wrong: number;
  /** The final time, once all five are found. */
  seconds?: number;
  /** The server has it, or has refused it for good. */
  sent?: boolean;
  refused?: boolean;
}

/** The clock starts once the first crowd has run on. */
export const begin = (day: number, now: number): Search => ({ day, crowdAt: now + RUN_ON_MS, times: [], wrong: 0 });
export const isDone = (s: Search): boolean => s.seconds !== undefined;
const tenth = (n: number): number => Math.round(n * 10) / 10;

/** Time so far, wrong taps included. */
export function timeSoFar(s: Search, now: number): number {
  const searching = isDone(s) || s.times.length >= CROWDS.length ? 0 : Math.max(0, (now - s.crowdAt) / 1000);
  return s.times.reduce((a, b) => a + b, 0) + searching + s.wrong * WRONG_SECONDS;
}

/** The rabbit in the current crowd has been found. The next crowd's clock starts after the cheer, seen or not. */
export function foundOne(s: Search, now: number): Search {
  const times = [...s.times, tenth(Math.max(0, (now - s.crowdAt) / 1000))];
  const next: Search = { ...s, times, crowdAt: now + CHEER_MS };
  if (times.length === CROWDS.length) next.seconds = tenth(timeSoFar(next, now));
  return next;
}

export function parseSearch(raw: unknown): Search | null {
  const r = raw as Partial<Search> | null;
  const number = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (!r || typeof r !== 'object' || !Number.isInteger(r.day) || !number(r.crowdAt) || !number(r.wrong)) return null;
  if (!Array.isArray(r.times) || r.times.length > CROWDS.length || !r.times.every(number)) return null;
  const s: Search = { day: r.day!, crowdAt: r.crowdAt, times: r.times, wrong: r.wrong };
  if (number(r.seconds)) s.seconds = r.seconds;
  else if (r.times.length === CROWDS.length) return null;
  if (r.sent === true) s.sent = true;
  if (r.refused === true) s.refused = true;
  return s;
}

/** Of two saves of the same day, the one that got further. */
export function further(a: Search | null, b: Search | null): Search | null {
  if (!a || !b) return a ?? b;
  if (a.day !== b.day) return a.day > b.day ? a : b;
  if (isDone(a) !== isDone(b)) return isDone(a) ? a : b;
  if (a.times.length !== b.times.length) return a.times.length > b.times.length ? a : b;
  return a.crowdAt <= b.crowdAt ? a : b;
}

export type Outcome = 'sent' | 'refused';
/** The save once the server has answered for `day`, or null when the player has moved on to another one. */
export const settled = (current: Search | null, day: number, outcome: Outcome): Search | null =>
  (current?.day === day ? { ...current, [outcome]: true } : null);

// ---------------------------------------------------------------- the board on the finish screen

export interface Row { place: number; name: string; avatar: string | null; score: number; me: boolean }
/** Places for finished rows, best first; the same score shares one. */
export function placed(rows: Omit<Row, 'place'>[]): Row[] {
  const sorted = rows.filter((r) => r.score > STARTED).sort((a, b) => b.score - a.score);
  let place = 0;
  return sorted.map((r, i) => ({ ...r, place: i && sorted[i - 1]!.score === r.score ? place : (place = i + 1) }));
}
/** Five rows at most: the leaders, and the player with whoever is just ahead and behind. `null` marks a gap. */
export function nearMe(rows: Row[]): (Row | null)[] {
  const k = rows.findIndex((r) => r.me);
  if (k < 5) return rows.slice(0, 5);
  const last = k === rows.length - 1;
  return [...rows.slice(0, 2), null, ...rows.slice(last ? k - 2 : k - 1, last ? k + 1 : k + 2)];
}

// ---------------------------------------------------------------- the streak

const KEEP_DAYS = 120;
export function parseDays(raw: unknown): number[] {
  const days = Array.isArray(raw) ? raw.filter((n): n is number => Number.isInteger(n)) : [];
  return [...new Set(days)].sort((a, b) => a - b).slice(-KEEP_DAYS);
}
/** Days in a row, ending today, or yesterday while today's isn't done. */
export function streakOf(days: readonly number[], today: number): number {
  const done = new Set(days);
  let day = done.has(today) ? today : today - 1;
  let n = 0;
  while (done.has(day--)) n++;
  return n;
}

// ---------------------------------------------------------------- sharing

/** A square a crowd: how quick, and nothing about where. */
export const squares = (times: readonly number[]): string => times.map((t) => (t < 5 ? '🟩' : t < 12 ? '🟨' : t < 25 ? '🟧' : '🟥')).join('');
export function shareText(s: Search, streak: number): string {
  const lines = [`Find the Rabbit #${numberOf(s.day)}: ${formatTime(s.seconds ?? 0)}`];
  if (s.times.length) lines.push(`🐰 ${squares(s.times)}`);
  if (streak > 1) lines.push(`🔥 ${streak} days in a row`);
  return lines.join('\n');
}
