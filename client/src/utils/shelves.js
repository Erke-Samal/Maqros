// SPDX-License-Identifier: AGPL-3.0-or-later
// own shelves and series. a group in the address of the library: ?shelf=Physics or ?series=Dune
import { compareTitles } from './titles.js';

const unique = (names) => [...new Set(names)].sort(compareTitles);
export const shelvesOf = (books) => unique(books.flatMap((book) => book.shelves ?? []));
export const seriesOf = (books) => unique(books.map((book) => book.series).filter(Boolean));

export function isInGroup(book, { shelf, series }) {
  return (!shelf || Boolean(book.shelves?.includes(shelf))) && (!series || book.series === series);
}

// a book without a number stands at the end
export const bySeries = (a, b) => (a.seriesNumber ?? Infinity) - (b.seriesNumber ?? Infinity) || compareTitles(a.title, b.title);

export const seriesLabel = ({ series, seriesNumber }) => (seriesNumber == null ? series : `${series} · ${seriesNumber}`);

// { name, position } or a list of them, as foliate-js gives it. null = the file says nothing about a series
export function seriesFromFile(metadata) {
  const first = [metadata?.belongsTo?.series].flat()[0];
  const name = typeof first?.name === 'string' ? first.name : Object.values(first?.name ?? {})[0];
  if (typeof name !== 'string' || !name.trim()) return null;
  const number = Number.parseFloat(first.position);
  return { series: name.trim(), number: Number.isFinite(number) ? number : null };
}
