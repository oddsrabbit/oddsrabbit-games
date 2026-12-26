// Rabbit Pets' money is carrots (docs/proposals/shared-progression.md §5.1).
// It was called clover until 2026-11, when clover became the name of the
// platform's own currency. Only the words and the art changed: the code and
// the saves still say `clover` (PetState.clover, earn(), tuning.ts), so no
// save is touched and no balance moves.

import type { PetState } from './sim';

/** The money in words, with its plural: "1 carrot", "3 carrots", "1,200 carrots". */
export function carrots(n: number): string {
  return `${n.toLocaleString()} ${n === 1 ? 'carrot' : 'carrots'}`;
}

/**
 * The one-time note for a rabbit from before the rename. Its mark lives in
 * `paid` with the one-off payouts, so it travels with her save to every
 * device; a rabbit adopted after the rename starts with it (sim.ts newPet).
 */
export const RENAME_MARK = 'note:carrots';
export const RENAME_NOTE = 'Clover is now carrots. You have exactly as many as before.';

/** Whether she still has to be told clover is now carrots. */
export const owesRenameNote = (s: PetState): boolean => !(s.paid ?? []).includes(RENAME_MARK);

/** Mark the note as shown (mutates `s`). Touches nothing else: her balance stays as it is. */
export function markRenameNote(s: PetState): void {
  if (owesRenameNote(s)) s.paid = [...(s.paid ?? []), RENAME_MARK];
}
