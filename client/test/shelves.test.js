// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { bySeries, isInGroup, nextInSeries, seriesFromFile, seriesLabel, seriesOf, shelvesOf } from '../src/utils/shelves.js';

const books = [
  { title: 'Мессия Дюны', series: 'Дюна', seriesNumber: 2, shelves: ['Фантастика', 'Қазақша'] },
  { title: 'Дюна', series: 'Дюна', seriesNumber: 1, shelves: ['Фантастика'] },
  { title: 'Дополнения', series: 'Дюна', seriesNumber: null, shelves: [] },
  { title: 'Calculus' }, // from the site, it has no shelves
];

test('shelves and series of a library', () => {
  assert.deepEqual(shelvesOf(books), ['Қазақша', 'Фантастика']);
  assert.deepEqual(seriesOf(books), ['Дюна']);
  const titles = (group) => books.filter((book) => isInGroup(book, group)).sort(bySeries).map((book) => book.title);
  assert.deepEqual(titles({ series: 'Дюна' }), ['Дюна', 'Мессия Дюны', 'Дополнения']);
  assert.deepEqual(titles({ shelf: 'Қазақша' }), ['Мессия Дюны']);
  assert.equal(titles({}).length, 4);
  assert.deepEqual(books.slice(1, 3).map(seriesLabel), ['Дюна · 1', 'Дюна']);
});

test('the series that a file names', () => {
  const read = (series) => seriesFromFile({ belongsTo: { series } });
  assert.deepEqual(read({ name: 'Dune', position: 2 }), { series: 'Dune', number: 2 });
  assert.deepEqual(read([{ name: { en: ' Dune ' }, position: '2.5' }]), { series: 'Dune', number: 2.5 });
  assert.deepEqual(read({ name: 'Dune', position: Number.NaN }), { series: 'Dune', number: null });
  for (const nothing of [null, undefined, [], { name: undefined }, { name: ' ' }]) assert.equal(read(nothing), null);
  assert.equal(seriesFromFile(undefined), null);
});

test('the next book of a series is offered when the reader has finished the one before it', () => {
  const book = (title, series, seriesNumber, progress, finished = false) => ({ title, series, seriesNumber, progress, finished, position: progress ? 'here' : null });
  const books = [
    book('A2', 'A', 2, 0), book('A1', 'A', 1, 0.9, true),
    book('B1', 'B', 1, 1), book('B2', 'B', 2, 0), // the last page is not the end yet
    book('C1', 'C', 1, 1, true),
    book('D', null, null, 1, true),
    book('E1', 'E', 1, 0, true), book('E2', 'E', 2, 0), // it was read on paper
  ];
  assert.deepEqual(nextInSeries(books).map(({ title }) => title), ['A2', 'E2']);
});
