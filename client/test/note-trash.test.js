// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { finishAllTrash, finishTrash, onRestored, restoreNote, trashNote, withoutTrash } from '../src/utils/noteTrash.js';

const notes = [{ id: 1 }, { id: 2 }, { id: 3 }];
const ids = () => withoutTrash(notes).map((note) => note.id);

test('a deleted note is hidden at once, comes back with undo and is deleted only once', async () => {
  const deleted = [];
  let loads = 0;
  const stop = onRestored(() => { loads += 1; });
  trashNote(1, async () => deleted.push(1));
  assert.deepEqual(ids(), [2, 3]);
  restoreNote(1);
  await finishTrash(1);
  assert.deepEqual([ids(), deleted, loads], [[1, 2, 3], [], 1]);

  trashNote(1, async () => deleted.push(1));
  trashNote(2, async () => deleted.push(2));
  await finishTrash(1);
  assert.deepEqual(deleted, [1]);
  await finishAllTrash();
  await finishAllTrash();
  restoreNote(2); // too late
  assert.deepEqual([ids(), deleted, loads], [[3], [1, 2], 1]);
  stop();
});

test('a note that could not be deleted is shown again', async () => {
  const errors = [];
  trashNote(3, async () => { throw new Error('no server'); }, (err) => errors.push(err.message));
  await finishTrash(3);
  assert.ok(ids().includes(3));
  assert.deepEqual(errors, ['no server']);
});
