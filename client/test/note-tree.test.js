// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { comparePlaces, linksOf, treeOf } from '../src/utils/noteTree.js';

const note = (id, position, chapter, more) => ({ id, ebookId: 'b', bookTitle: 'Book', position, chapter, links: [], ...more });

test('places are compared as numbers', () => {
  const places = ['epubcfi(/6/10!/4/2)', 'epubcfi(/6/8[ch99]!/4/2,/1:0,/1:5)', 'epubcfi(/6/8!/4)', null, 'epubcfi(/6/8!/4/2,/1:0,/1:4)'];
  assert.deepEqual(places.toSorted(comparePlaces), [null, places[2], places[4], places[1], places[0]]);
  assert.equal(comparePlaces(places[0], places[0]), 0);
});

test('book, chapters, notes', () => {
  const notes = [
    { id: 't', ebookId: null, text: 'A thought' },
    note('c', 'epubcfi(/6/10!/2)', 'Two'),
    note('b', 'epubcfi(/6/4!/6)', 'One'),
    note('a', 'epubcfi(/6/4!/2)', 'One'),
    note('d', 'epubcfi(/6/2!/2)', null),
  ];
  const ids = (list) => list.map((one) => one.id).join('');
  const [thoughts, book] = treeOf(notes);
  assert.deepEqual([thoughts.id, thoughts.title, ids(thoughts.notes)], ['', null, 't']);
  assert.deepEqual([book.title, ids(book.notes)], ['Book', 'd']);
  assert.deepEqual(book.chapters.map((one) => [one.title, ids(one.notes)]), [['One', 'ab'], ['Two', 'c']]);
});

test('a link is drawn once, and only when both notes are here', () => {
  const notes = [note('a', '', '', { links: [{ id: 'b' }, { id: 'gone' }] }), note('b', '', '', { links: [{ id: 'a' }] }), { id: 'old' }];
  assert.deepEqual(linksOf(notes), [['a', 'b']]);
});
