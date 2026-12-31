// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { booksOf, firstOf, groupsOf } from '../src/utils/noteList.js';

const note = (id, day, book, position, chapter) => ({ id, createdAt: `2026-12-${day}T12:00:00Z`, ebookId: book ?? null, bookTitle: book && `Title ${book}`, position, chapter });
const notes = [
  note('n1', '10', 'b', 'epubcfi(/6/10!/4/2)', 'Two'),
  note('n2', '12', 'a', 'epubcfi(/6/8!/4/2)', 'One'),
  note('n3', '11', 'b', 'epubcfi(/6/8!/4/2)', 'One'),
  note('n4', '09'),
];
const ids = (groups) => groups.map((group) => group.notes.map((one) => one.id).join(''));

test('notes in every order and in every group', () => {
  assert.deepEqual(ids(groupsOf(notes, { sort: 'new', group: 'none' })), ['n2n3n1n4']);
  assert.deepEqual(ids(groupsOf(notes, { sort: 'old', group: 'none' })), ['n4n1n3n2']);
  assert.deepEqual(ids(groupsOf(notes, { sort: 'new', group: 'book' })), ['n2', 'n3n1', 'n4']);
  assert.deepEqual(ids(groupsOf(notes, { sort: 'place', group: 'book' })), ['n4', 'n2', 'n3n1'], 'the place in the book, not the time');
  assert.deepEqual(groupsOf(notes, { sort: 'place', group: 'chapter' }).map(({ book, chapter }) => [book, chapter]), [[undefined, undefined], ['Title a', 'One'], ['Title b', 'One'], ['Title b', 'Two']]);
  assert.equal(groupsOf(notes, { sort: 'new', group: 'day' }).length, 4);
  assert.deepEqual(booksOf(notes), [['a', 'Title a', 1], ['b', 'Title b', 2]]);
});

test('a long list comes in parts, a closed group takes no place in them', () => {
  const groups = groupsOf(notes, { sort: 'new', group: 'book' });
  assert.deepEqual(ids(firstOf(groups, new Set(), 2)), ['n2', 'n3']);
  assert.deepEqual(firstOf(groups, new Set(), 2).map(({ count }) => count), [1, 2]);
  assert.deepEqual(ids(firstOf(groups, new Set(['book:b']), 2)), ['n2', '', 'n4']);
});
