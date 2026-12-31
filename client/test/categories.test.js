// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { authorAndTitle } from '../src/utils/bookFiles.js';
import { categoriesOf, detailsFromFile, languageCode, languageName } from '../src/utils/categories.js';
import { categoriesIn, doublesOf, groupBooks, isInGroup, languagesOf } from '../src/utils/shelves.js';

const of = (...genres) => categoriesOf({ title: 'x', genres });

test('genres of shops and programs become a few categories', () => {
  assert.deepEqual(of('sf_space'), ['sf']);
  assert.deepEqual(of('sf_fantasy'), ['fantasy']);
  assert.deepEqual(of('det_classic', 'prose_classic'), ['detective', 'prose']);
  assert.deepEqual(of('prose_classic', 'det_classic'), ['detective', 'prose'], 'prose says the least');
  assert.deepEqual(of('FICTION / Science Fiction / Space Opera'), ['sf']);
  assert.deepEqual(of('Fiction'), ['prose']);
  assert.deepEqual(of('Научная фантастика'), ['sf']);
  assert.deepEqual(of('Любовные романы'), ['romance']);
  assert.deepEqual(of('Тарих'), ['history']);
  assert.deepEqual(of('Balloons'), []);
  assert.deepEqual(of('Starting over'), [], 'art is not in "starting"');
  assert.deepEqual(of('Aftermath'), []);
});

test('a title is asked only when the file has no genres, and only about textbooks', () => {
  assert.deepEqual(categoriesOf({ title: 'Introduction to Linear Algebra', genres: [] }), ['math']);
  assert.deepEqual(categoriesOf({ title: 'Введение в алгоритмы' }), ['programming']);
  assert.deepEqual(categoriesOf({ title: 'The History of Mr Polly', genres: null }), []);
  assert.deepEqual(categoriesOf({ title: 'Quantum of Solace', genres: ['thriller'] }), ['detective']);
});

test('details are taken from the metadata of any format', () => {
  assert.deepEqual(detailsFromFile({
    language: ['ru-RU'], published: '1965-08-01', publisher: { name: 'Chilton' }, description: ' <p>Sand</p> ', subject: [{ name: 'sf_epic' }, 'Desert; Planets'],
  }), { language: 'ru', year: 1965, publisher: 'Chilton', about: '<p>Sand</p>', genres: ['sf_epic', 'Desert', 'Planets'] });
  assert.deepEqual(detailsFromFile(), { language: null, year: null, publisher: null, about: null, genres: [] });
  assert.equal(detailsFromFile({ published: '01.02.2004' }).year, 2004);
  assert.equal(detailsFromFile({ published: '0101-01-01' }).year, null);
});

test('one language has many tags', () => {
  assert.deepEqual(['rus', 'ru-RU', 'en_US', 'kk', '', null, '???'].map(languageCode), ['ru', 'ru', 'en', 'kk', '', '', '']);
  assert.equal(languageName('ru', 'ru'), 'Русский');
});

test('an author is found in the name of a file', () => {
  assert.deepEqual(authorAndTitle('Frank Herbert - Dune'), { author: 'Frank Herbert', title: 'Dune' });
  assert.deepEqual(authorAndTitle('Толстой Л. Н. — Война и мир'), { author: 'Толстой Л. Н.', title: 'Война и мир' });
  for (const name of ['Dune - Part Two', 'Linear Algebra - Lectures', 'Lecture 12 - Trees', 'Dune']) {
    assert.deepEqual(authorAndTitle(name), { author: '', title: name });
  }
});

test('books are filtered, grouped and compared', () => {
  const books = [
    { id: 1, title: 'Dune', author: 'Frank Herbert', genres: ['sf'], language: 'en' },
    { id: 2, title: 'DUNE.', author: 'Herbert F.', genres: [], language: 'eng' },
    { id: 3, title: 'Dune', author: 'Someone Else', genres: [], language: 'ru' },
    { id: 4, title: 'Emma', author: null },
  ];
  assert.deepEqual([...doublesOf(books)], [1, 2]);
  assert.deepEqual(categoriesIn(books), ['sf']);
  assert.deepEqual(languagesOf(books), ['en', 'ru']);
  assert.deepEqual(books.filter((b) => isInGroup(b, { language: 'en' })).map((b) => b.id), [1, 2]);
  assert.deepEqual(books.filter((b) => isInGroup(b, { category: 'sf' })).map((b) => b.id), [1]);
  assert.deepEqual(groupBooks(books, (b) => b.author ?? '').map(([name, list]) => [name, list.length]), [['Frank Herbert', 1], ['Herbert F.', 1], ['Someone Else', 1], ['', 1]]);
});
