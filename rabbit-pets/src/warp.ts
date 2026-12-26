// The time warp: "8 hours of her income, now", in carrots. It's the one thing
// in Rabbit Pets bought with the platform's clover (item `warp-8h`, through
// `wallet.spend`), and clover only ever flows in: carrots never become clover
// (docs/proposals/shared-progression.md §5.2; the economy doc's §6.1).
//
// Her income is a typical day at her level, worked out from the save: her
// daily gift at her streak and a day of care up to the cap, both at her carrot
// rate, one harvest of each garden bed, and a day of the yard. Finds, wild
// visitors, foraging and friends are left out: they vary, and a warp
// shouldn't pay for play. A floor keeps a new player's warp worth having.
//
// A purchase is two steps, so a spend whose answer is lost pays exactly once:
// startWarp() records the key and the carrots before the spend is sent, and
// finishWarp() pays them once the server says the key was charged (a retry
// with the same key comes back `replayed`). Pure, tested in warp.test.ts.

import { earn, rate } from './economy';
import { plotCount, sproutClover } from './extras';
import type { PetState } from './sim';
import { BOND_DAILY_CAP, CLOVER, WARP } from './tuning';
import { perHour } from './yard';

/** The platform's item key for the warp (the server's catalog). */
export const WARP_ITEM = 'warp-8h';

/** Spends this one game sent that hadn't come back yet, and the last few paid. */
export interface WarpState {
  /** A spend sent (or about to be) and not yet answered: pay these carrots for this key. */
  pending: { key: string; carrots: number; atMs: number } | null;
  /** Keys already paid, newest last, so a replay never pays twice. */
  paid: string[];
}

/** Her warps, made safe: the save can come from another device or version. */
export function warpOf(s: PetState): WarpState {
  const w = s.warp as Partial<WarpState> | undefined;
  const p = w?.pending;
  const pending = p && typeof p.key === 'string' && typeof p.carrots === 'number' && p.carrots > 0
    ? { key: p.key, carrots: Math.floor(p.carrots), atMs: typeof p.atMs === 'number' ? p.atMs : 0 }
    : null;
  const paid = Array.isArray(w?.paid) ? w.paid.filter((k): k is string => typeof k === 'string') : [];
  return { pending, paid };
}

/** A typical day's carrots at her level (see the top of this file). */
export function dailyIncome(s: PetState): number {
  const streak = Math.max(1, s.gift.streak);
  const gift = Math.min(CLOVER.giftMax, CLOVER.giftBase + CLOVER.giftStep * (streak - 1));
  const care = BOND_DAILY_CAP * CLOVER.perCare;
  const active = (gift + care) * rate(s).total;
  const garden = plotCount(s) * sproutClover(s);
  const yard = perHour(s) * 24;
  return active + garden + yard;
}

/** What one warp pays her now. */
export function warpCarrots(s: PetState): number {
  return Math.max(WARP.floor, Math.round((dailyIncome(s) * WARP.hours) / 24));
}

/**
 * A fresh key for one purchase: `[A-Za-z0-9._:-]{1,64}`, as the wallet needs.
 * `nonce` is the caller's randomness (crypto.getRandomValues in the game).
 */
export function newWarpKey(petId: string, nowMs: number, nonce: string): string {
  const pet = petId.replace(/[^A-Za-z0-9]/g, '').slice(0, 16) || 'pet';
  const n = nonce.replace(/[^A-Za-z0-9]/g, '').slice(0, 16) || '0';
  return `warp.${pet}.${nowMs.toString(36)}.${n}`;
}

/**
 * Record a purchase before its spend is sent. One at a time: while a spend is
 * pending, this returns that one unchanged so the caller retries its key.
 */
export function startWarp(input: PetState, key: string, nowMs: number): { state: PetState; key: string; carrots: number } {
  const w = warpOf(input);
  if (w.pending) return { state: input, key: w.pending.key, carrots: w.pending.carrots };
  const carrots = warpCarrots(input);
  return { state: { ...input, warp: { ...w, pending: { key, carrots, atMs: nowMs } } }, key, carrots };
}

/**
 * The server charged `key` (fresh or `replayed`): pay the carrots recorded for
 * it, once. A key already paid pays nothing; so does one this save never
 * started (another device's purchase reaches this one through the save).
 */
export function finishWarp(input: PetState, key: string): { state: PetState; carrots: number } {
  const w = warpOf(input);
  if (w.paid.includes(key) || w.pending?.key !== key) return { state: input, carrots: 0 };
  const state: PetState = { ...input };
  const carrots = earn(state, 'warp', w.pending.carrots);
  state.warp = { pending: null, paid: [...w.paid, key].slice(-WARP.keepPaid) };
  return { state, carrots };
}

/** The server refused `key` for good (not enough clover, this week's limit): forget it, nothing paid. */
export function dropWarp(input: PetState, key: string): PetState {
  const w = warpOf(input);
  if (w.pending?.key !== key) return input;
  return { ...input, warp: { ...w, pending: null } };
}

/**
 * Wallet codes that mean the spend will never go through with this key, so
 * the pending warp is dropped. Anything else (offline, rate-limited, a
 * failure) keeps it to retry with the same key next time. So do signed out,
 * no scope and clover not open (`unauthorized`, `forbidden`, `unavailable`):
 * those are answered before the key is looked up, so an earlier try whose
 * answer was lost may still have been charged.
 */
export const WARP_REFUSED: ReadonlySet<string> = new Set([
  'wallet/insufficient', 'wallet/limit', 'wallet/unknown-item', 'wallet/invalid', 'wallet/key-reused',
]);
