// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { bySeries, isInGroup, seriesFromFile, seriesLabel, seriesOf, shelvesOf } from '../src/utils/shelves.js';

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
