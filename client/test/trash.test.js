// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { lastDays, oneList } from '../src/utils/trashList.js';

const thing = (id, daysLeft, kind = 'note') => ({ kind, id, daysLeft });

test('the reader hears once about things that are deleted forever soon', () => {
  const items = [thing('a', 1), thing('b', 2), thing('c', 3), thing('d', null)];
  const first = lastDays(items, []);
  assert.equal(first.fresh, 2);
  assert.deepEqual(first.told, ['note a', 'note b']);
  assert.equal(lastDays(items, first.told).fresh, 0);
  const next = lastDays([...items, thing('a', 1, 'word')], first.told);
  assert.equal(next.fresh, 1, 'a word is not the note with the same id');
});

test('what left the trash is heard about again when it comes there again', () => {
  const { told } = lastDays([thing('b', 2)], ['note a', 'note b']);
  assert.deepEqual(told, ['note b']);
  assert.equal(lastDays([thing('a', 1)], told).fresh, 1);
});

test('books and the other things are one list, the last days first', () => {
  const list = oneList([{ id: 'x', title: 'Book', author: 'Me', daysLeft: 9 }], [thing('a', 3), thing('b', 12)]);
  assert.deepEqual(list.map(({ kind, id }) => `${kind} ${id}`), ['note a', 'book x', 'note b']);
  assert.deepEqual(oneList([{ id: 'x', title: 'Book', daysLeft: null }], [thing('a', null)]).length, 2);
});
