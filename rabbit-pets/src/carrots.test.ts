import assert from 'node:assert/strict';
import test from 'node:test';

import { carrots, markRenameNote, owesRenameNote, RENAME_MARK } from './carrots';
import { settleLumps } from './economy';
import { newPet, type PetState } from './sim';

const NOON = Date.UTC(2026, 10, 23, 12, 0);

test('carrots in words: one carrot, many carrots, big numbers grouped', () => {
  assert.equal(carrots(1), '1 carrot');
  assert.equal(carrots(0), '0 carrots');
  assert.equal(carrots(3), '3 carrots');
  assert.equal(`+${carrots(20)}`, '+20 carrots');
  assert.equal(carrots(1200), `${(1200).toLocaleString()} carrots`);
});

test('the rename note: once, for a rabbit from before it, and never for one adopted after', () => {
  const fresh = newPet('new-pet', 'Pip', 'snow', NOON, 'UTC');
  assert.equal(owesRenameNote(fresh), false, 'adopted after the rename: nothing to tell');

  // a save from before: `paid` holds its payouts but not the mark (or is missing altogether)
  const old: PetState = { ...newPet('old-pet', 'Hazel', 'cocoa', NOON, 'UTC'), clover: 1234, paid: ['bond:2', 'streak:7'] };
  const older: PetState = { ...old, paid: undefined };
  assert.equal(owesRenameNote(old), true);
  assert.equal(owesRenameNote(older), true);

  markRenameNote(old);
  markRenameNote(older);
  assert.equal(owesRenameNote(old), false, 'shown once');
  assert.equal(old.clover, 1234, 'her balance is exactly as it was');
  assert.deepEqual(old.paid, ['bond:2', 'streak:7', RENAME_MARK], 'her payouts are kept');
  assert.deepEqual(older.paid, [RENAME_MARK]);

  // marking again changes nothing, and the mark survives the save going through the economy
  markRenameNote(old);
  assert.deepEqual(old.paid, ['bond:2', 'streak:7', RENAME_MARK]);
  settleLumps(old);
  assert.equal(owesRenameNote(old), false);
  // and in a copy, as another device reads it
  assert.equal(owesRenameNote(JSON.parse(JSON.stringify(old)) as PetState), false);
});
