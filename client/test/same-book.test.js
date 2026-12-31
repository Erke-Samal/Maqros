// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { isSameBook } from '../src/utils/sameBook.js';

test('only the same title with the same author is the same book', () => {
  const book = { title: 'The Time Machine', author: 'Wells, H. G.' };
  assert.ok(isSameBook(book, { title: 'The time machine.', author: 'Herbert George Wells' }));
  assert.ok(isSameBook({ title: 'Ёлка', author: 'Михаил Зощенко' }, { title: 'Елка', author: 'М. Зощенко' }));
  assert.ok(isSameBook({ ...book, title: 'Time Machine: An Invention (illustrated)' }, { title: 'The Time Machine', author: 'H. G. Wells' }));
  // the author in other letters
  assert.ok(isSameBook({ title: 'Қан мен тер', author: 'Әбдіжәміл Нұрпейісов' }, { title: 'Қан мен тер', author: 'Абдижамил Нурпеисов' }));
  assert.ok(isSameBook({ title: 'Dune', author: 'Frank Herbert' }, { title: 'Dune', author: 'Фрэнк Герберт' }));
  assert.ok(!isSameBook({ title: 'Стихи', author: 'Ольга Берггольц' }, { title: 'Стихи', author: 'Олег Чухонцев' }));
  assert.ok(!isSameBook({ title: 'Dune: Messiah', author: 'Frank Herbert' }, { title: 'Dune', author: 'Frank Herbert' }));
  assert.ok(!isSameBook(book, { title: 'The Time Machine 2', author: 'H. G. Wells' }));
  assert.ok(!isSameBook(book, { title: 'The Time Machine', author: 'H. G. Other' }));
  assert.ok(!isSameBook({ ...book, author: null }, { title: 'The Time Machine', author: 'H. G. Wells' }));
  assert.ok(!isSameBook({ title: '!', author: 'A' }, { title: '?', author: 'A' }));
});
