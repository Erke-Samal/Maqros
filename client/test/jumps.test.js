// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { findJumps } from '../src/utils/jumps.js';

const books = [{ id: 1, title: 'Чёрный обелиск', author: 'Ремарк' }, { id: 2, title: 'Обелиск', author: 'Быков' }, { id: 3, title: 'Dune', author: 'Frank Herbert' }];
const notes = [{ id: 9, ebookId: 3, position: 'a/b', text: 'Fear is the mind-killer', bookTitle: 'Dune' }, { id: 10, text: 'Мысль без книги' }, { id: 11, ebookId: 3, position: 'x', text: '' }];
const places = [{ to: '/stats', icon: 'chart', title: 'Время чтения' }];
const titles = (text) => findJumps(text, { books, notes, places }).map((one) => one.title);

test('without letters there are the last books and the pages, no notes', () => {
  assert.deepEqual(titles(' '), ['Чёрный обелиск', 'Обелиск', 'Dune', 'Время чтения']);
});

test('a name that starts with the letters is the first', () => {
  assert.deepEqual(titles('обел'), ['Обелиск', 'Чёрный обелиск']);
  assert.deepEqual(titles('черный рем'), ['Чёрный обелиск']);
  assert.deepEqual(titles('нет такого'), []);
});

test('almost right letters find too', () => {
  assert.deepEqual(titles('обелмск'), ['Чёрный обелиск', 'Обелиск']);
  assert.deepEqual(titles('dune'), ['Dune', 'Fear is the mind-killer']);
  assert.deepEqual(titles('remark'), ['Чёрный обелиск']);
});

test('a note opens its place in the book, or the page of notes', () => {
  const jump = (text) => findJumps(text, { books, notes, places }).find((one) => one.icon === 'note').to;
  assert.equal(jump('fear'), '/read/3?at=a%2Fb');
  assert.equal(jump('мысль'), '/notes?note=10');
});
