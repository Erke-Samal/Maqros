// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { findIn, heard, isNear, otherKeyboard } from '../src/utils/spelling.js';

const books = ['Преступление и наказание Фёдор Достоевский', 'The Hobbit J. R. R. Tolkien', 'Абай жолы Мұхтар Әуезов', 'Вишнёвый сад Антон Чехов', 'War and Peace Leo Tolstoy', 'Том Сойер Марк Твен'];
const find = (text) => findIn(books, String, text).map((one) => books.indexOf(one));

test('the keyboard of the other language', () => {
  assert.equal(otherKeyboard('ghtcnegktybt'), 'преступление');
  assert.equal(otherKeyboard('рщиише'), 'hobbit');
  assert.equal(otherKeyboard('1984'), null);
  assert.deepEqual(find('ghtcnegktybt'), [0]);
  assert.deepEqual(find('рщииш'), [1]);
  assert.deepEqual(find('dbiytdsq cfl'), [3]);
});

test('slips of the finger', () => {
  for (const text of ['приступление', 'преступлние', 'перступление', 'достаевский', 'преступление и наказние']) assert.deepEqual(find(text), [0], text);
  assert.deepEqual(find('hobit'), [1]);
  assert.deepEqual(find('tolkein'), [1]);
  assert.deepEqual(find('абай жолй'), [2]);
  assert.ok(isNear('хобит', 'хоббит', 1));
  assert.ok(!isNear('дом', 'том', 0));
});

test('names in other letters', () => {
  for (const [one, other] of [['Чехов', 'Chekhov'], ['Толстой', 'Tolstoy'], ['Мұхтар', 'Мухтар'], ['Пушкин', 'Pushkin'], ['Brontë', 'Bronte']]) assert.equal(heard(one), heard(other));
  assert.deepEqual(find('dostoevsky'), [0]);
  assert.deepEqual(find('Dostoyevsky prestuplenie'), [0]);
  assert.deepEqual(find('chekhov'), [3]);
  assert.deepEqual(find('толстой'), [4]);
  assert.deepEqual(find('мухтар ауезов'), [2]);
});

test('right words are not mixed with almost right ones, and nonsense finds nothing', () => {
  assert.deepEqual(findIn(['Дом', 'Том Сойер', 'Дома'], String, 'дом'), ['Дом', 'Дома']);
  assert.deepEqual(find('кот'), []);
  assert.deepEqual(find('абракадабра'), []);
  assert.deepEqual(find('?!'), []);
  assert.equal(find('  ').length, books.length);
});
