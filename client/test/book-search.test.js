// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { readSearch } from '../src/utils/bookSearch.js';

const books = [
  { title: 'Дюна', author: 'Фрэнк Герберт', year: 1965, language: 'ru', genres: ['sf'], shelves: ['Лето'], format: 'fb2', position: 'x', progress: 1, finished: false },
  { title: 'The Hobbit', author: 'J. R. R. Tolkien', year: 1937, language: 'en', genres: ['Fantasy'], shelves: [], format: 'epub', favorite: true, progress: 0 },
  { title: 'Абай жолы', author: 'Мұхтар Әуезов', year: 1942, language: 'kk', genres: ['роман'], shelves: ['Лето', 'Қазақша'], format: 'epub', position: 'x', progress: 0.9, finished: true },
  { title: 'Calculus: Made Easy', author: null, format: 'pdf', progress: 0 },
  { title: 'Slow Reading', author: 'John Miedema', format: 'txt', progress: 0, finished: true }, // on paper
];
const names = { nameOfCategory: (key) => ({ sf: 'Фантастика' })[key] ?? key, nameOfLanguage: (code) => ({ kk: 'Қазақ тілі', ru: 'Русский', en: 'Английский' })[code] };
const find = (text) => books.filter(readSearch(text, names).check).map((book) => book.title);

test('words are looked for everywhere, in any order', () => {
  assert.equal(find('').length, 5);
  assert.deepEqual(find('герберт дюна'), ['Дюна']);
  assert.deepEqual(find('"made easy"'), ['Calculus: Made Easy']);
  assert.deepEqual(find('calculus: made'), ['Calculus: Made Easy']);
  assert.deepEqual(find('1937'), ['The Hobbit']);
});

test('fields, in three languages', () => {
  assert.deepEqual(find('author:tolkien'), ['The Hobbit']);
  assert.deepEqual(find('автор:"фрэнк герберт"'), ['Дюна']);
  assert.deepEqual(find('полка:лето'), ['Дюна', 'Абай жолы']);
  assert.deepEqual(find('жанр:фантастика'), ['Дюна']);
  assert.deepEqual(find('тіл:қазақ'), ['Абай жолы']);
  assert.deepEqual(find('language:en'), ['The Hobbit']);
  assert.deepEqual(find('format:epub is:favorite'), ['The Hobbit']);
  assert.deepEqual(find('is:finished'), ['Абай жолы', 'Slow Reading']);
  assert.deepEqual(find('is:reading'), ['Дюна']);
  assert.deepEqual(find('is:unread'), ['The Hobbit', 'Calculus: Made Easy']);
});

test('years and a minus', () => {
  assert.deepEqual(find('year:1940-1970'), ['Дюна', 'Абай жолы']);
  assert.deepEqual(find('year:-1940'), ['The Hobbit']);
  assert.deepEqual(find('year:>1942'), ['Дюна']);
  assert.deepEqual(find('год:<1942'), ['The Hobbit']);
  assert.deepEqual(find('year:1965'), ['Дюна']);
  assert.deepEqual(find('format:epub -shelf:лето'), ['The Hobbit']);
  assert.deepEqual(find('-дюна -hobbit -абай -slow'), ['Calculus: Made Easy']);
});

test('only the free words go to the search inside the books', () => {
  assert.deepEqual([readSearch('author:tolkien ring').words, readSearch('author:tolkien ring').fields], ['ring', true]);
  assert.deepEqual([readSearch('white rabbit').words, readSearch('white rabbit').fields], ['white rabbit', false]);
  assert.equal(readSearch('Dune: Messiah').words, 'Dune: Messiah');
  assert.equal(readSearch('author:').fields, false); // it is still being written
});

test('words that are almost right, when nothing was found', () => {
  const near = (text) => books.filter(readSearch(text, names).loose).map((book) => book.title);
  assert.deepEqual(near('tolkin'), ['The Hobbit']);
  assert.deepEqual(near('author:толкин'), ['The Hobbit']);
  assert.deepEqual(near('дбна'), []);
  assert.deepEqual(near('l.yf'), ['Дюна']);
  assert.deepEqual(near('ауезов -shelf:лето'), []);
});
