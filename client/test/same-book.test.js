// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { isSameBook } from '../src/utils/sameBook.js';

test('only the same title with the same author is the same book', () => {
  const book = { title: 'The Time Machine', author: 'Wells, H. G.' };
  assert.ok(isSameBook(book, { title: 'The time machine.', author: 'Herbert George Wells' }));
  assert.ok(isSameBook({ title: 'Ёлка', author: 'Михаил Зощенко' }, { title: 'Елка', author: 'М. Зощенко' }));
  assert.ok(isSameBook({ ...book, title: 'Time Machine: An Invention (illustrated)' }, { title: 'The Time Machine', author: 'H. G. Wells' }));
  assert.ok(!isSameBook({ title: 'Dune: Messiah', author: 'Frank Herbert' }, { title: 'Dune', author: 'Frank Herbert' }));
  assert.ok(!isSameBook(book, { title: 'The Time Machine 2', author: 'H. G. Wells' }));
  assert.ok(!isSameBook(book, { title: 'The Time Machine', author: 'H. G. Other' }));
  assert.ok(!isSameBook({ ...book, author: null }, { title: 'The Time Machine', author: 'H. G. Wells' }));
  assert.ok(!isSameBook({ title: '!', author: 'A' }, { title: '?', author: 'A' }));
});
