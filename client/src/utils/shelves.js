// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// own shelves and series, and groups that are made by themselves. in the address of the library: ?shelf=Physics or ?category=math
import { CATEGORIES, categoriesOf, languageCode } from './categories.js';
import { compareTitles } from './titles.js';

const unique = (names) => [...new Set(names)].sort(compareTitles);
export const shelvesOf = (books) => unique(books.flatMap((book) => book.shelves ?? []));
export const seriesOf = (books) => unique(books.map((book) => book.series).filter(Boolean));

export const languagesOf = (books) => [...new Set(books.map((book) => languageCode(book.language)).filter(Boolean))];
export function categoriesIn(books) {
  const found = new Set(books.flatMap(categoriesOf));
  return Object.keys(CATEGORIES).filter((key) => found.has(key));
}

export function isInGroup(book, { shelf, series, category, language }) {
  return (!shelf || Boolean(book.shelves?.includes(shelf))) && (!series || book.series === series)
    && (!category || categoriesOf(book).includes(category)) && (!language || languageCode(book.language) === language);
}

const plain = (text) => (text ?? '').normalize('NFC').toLowerCase().replaceAll('ё', 'е');
const lettersOf = (text) => plain(text).replace(/[^\p{L}\p{N}+#]/gu, '');
const wordsOf = (text) => plain(text).split(/[^\p{L}]+/u).filter((word) => word.length > 2);

// ids of books that are here more than once: another format, another scan. the title must be the same, and one word of
// the author too, "Герберт Ф." and "Фрэнк Герберт" are one person
export function doublesOf(books) {
  const byTitle = Map.groupBy(books, (book) => lettersOf(book.title));
  const doubles = new Set();
  for (const [title, same] of byTitle) {
    if (!title || same.length < 2) continue;
    for (const book of same) {
      const words = wordsOf(book.author);
      const isSame = (other) => other !== book && (!words.length || !other.author || wordsOf(other.author).some((word) => words.includes(word)));
      if (same.some(isSame)) doubles.add(book.id);
    }
  }
  return doubles;
}

// [[name, books], ...] in the order of the names, books without a name are the last. nameOf gives '' for them
export function groupBooks(books, nameOf) {
  const groups = [...Map.groupBy(books, nameOf)];
  return groups.sort(([a], [b]) => (a === '') - (b === '') || compareTitles(a, b));
}

// a book without a number stands at the end
export const bySeries = (a, b) => (a.seriesNumber ?? Infinity) - (b.seriesNumber ?? Infinity) || compareTitles(a.title, b.title);

// the book to take after the last one, when the reader has finished it, of every series that is started
export function nextInSeries(books) {
  return seriesOf(books).flatMap((name) => {
    const all = books.filter((book) => book.series === name).sort(bySeries);
    const last = all.findLastIndex((book) => book.position || book.finished);
    return last >= 0 && all[last].finished && all[last + 1] ? [all[last + 1]] : [];
  });
}

export const seriesLabel = ({ series, seriesNumber }) => (seriesNumber == null ? series : `${series} · ${seriesNumber}`);

// { name, position } or a list of them, as foliate-js gives it. null = the file says nothing about a series
export function seriesFromFile(metadata) {
  const first = [metadata?.belongsTo?.series].flat()[0];
  const name = typeof first?.name === 'string' ? first.name : Object.values(first?.name ?? {})[0];
  if (typeof name !== 'string' || !name.trim()) return null;
  const number = Number.parseFloat(first.position);
  return { series: name.trim(), number: Number.isFinite(number) ? number : null };
}
