// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the search of the library: words, "a phrase", author:tolkien, year:1950-1970, is:unread, and a minus before what is not wanted
import { categoriesOf, languageCode } from './categories.js';
import { looksLike, plain } from './spelling.js';

// the names of the fields in the three languages of the program
const FIELDS = {
  title: 'title название атауы',
  author: 'author автор',
  series: 'series серия топтама',
  shelf: 'shelf полка сөре',
  genre: 'genre жанр',
  year: 'year год жыл жылы',
  language: 'language язык тіл тілі',
  publisher: 'publisher издательство баспа',
  format: 'format формат пішім',
  is: 'is это бұл',
};
const LOOSE = ['title', 'author', 'series', 'publisher']; // here a name can be written almost right
const FIELD_OF = new Map(Object.entries(FIELDS).flatMap(([field, names]) => names.split(' ').map((name) => [name, field])));

const STATES = {
  unread: [(book) => !book.position, 'unread new новая непрочитанная оқылмаған жаңа'],
  reading: [(book) => Boolean(book.position) && book.progress < 0.99, 'reading читаю оқып'],
  finished: [(book) => book.progress >= 0.99, 'finished прочитана прочитано оқылған'],
  favorite: [(book) => book.favorite, 'favorite избранная избранное таңдаулы'],
};
const STATE_OF = new Map(Object.values(STATES).flatMap(([check, names]) => names.split(' ').map((name) => [name, check])));

// "1950-1970", ">1950", "<1970", "1965"
function yearCheck(value) {
  const [, sign, from, dash, to] = /^([<>]?)(\d{1,4})?(-?)(\d{1,4})?$/.exec(value) ?? [];
  if (!from && !to) return null;
  if (sign === '>') return (year) => year > from;
  if (sign === '<') return (year) => year < from;
  return dash ? (year) => year >= (from ?? 0) && year <= (to ?? 9999) : (year) => year === Number(from);
}

function checkOf(field, value, nameOfCategory, nameOfLanguage) {
  const has = (texts) => texts.some((text) => plain(text).includes(value));
  switch (field) {
    case 'year': {
      const check = yearCheck(value);
      return check && ((book) => Boolean(book.year) && check(book.year));
    }
    case 'is':
      return STATE_OF.get(value) ?? null;
    case 'shelf':
      return (book) => has(book.shelves ?? []);
    case 'genre':
      return (book) => has([...(book.genres ?? []), ...categoriesOf(book).flatMap((key) => [key, nameOfCategory(key)])]);
    case 'language': // "kk" or "Қазақ тілі"
      return (book) => {
        const code = languageCode(book.language);
        return Boolean(code) && (code === value || plain(nameOfLanguage(code)).startsWith(value));
      };
    default:
      return (book) => has([book[field]]);
  }
}

// { check, loose, words, fields }: check(book), loose(book) = the same when nothing was found, for words that are almost right. words = the text without fields for the search inside the books, fields = were there any
export function readSearch(text, { nameOfCategory = String, nameOfLanguage = String } = {}) {
  const checks = [];
  const looseChecks = [];
  const words = [];
  let fields = false;
  for (const [all, minus, name, quoted, open] of text.matchAll(/(-?)(?:(\p{L}+):)?(?:"([^"]*)"?|([^\s"]+))/gu)) {
    const value = plain(quoted ?? open).trim();
    if (!value) continue;
    const field = name && FIELD_OF.get(plain(name));
    let near = null;
    let check = field && checkOf(field, value, nameOfCategory, nameOfLanguage);
    if (check || (minus && !name)) fields = true;
    if (check && LOOSE.includes(field)) {
      const isLike = looksLike(value);
      near = (book) => isLike(book[field]);
    }
    if (!check) {
      // "Dune: Messiah" and a field that is still being written are ordinary words
      const word = name ? plain(all.slice(minus.length)).replaceAll('"', '') : value;
      const isLike = looksLike(word);
      const textOf = (book) => [book.title, book.author, book.series, book.year, book.publisher, ...(book.shelves ?? []), ...(book.genres ?? [])].join(' ');
      check = (book) => plain(textOf(book)).includes(word);
      near = (book) => isLike(textOf(book));
      if (!minus) words.push(name ? all : quoted ?? open);
    }
    const exact = check;
    checks.push(minus ? (book) => !exact(book) : exact);
    looseChecks.push(minus || !near ? checks.at(-1) : near); // a minus takes away only what was meant
  }
  const all = (list) => (book) => list.every((check) => check(book));
  return { check: all(checks), loose: all(looseChecks), words: words.join(' '), fields };
}

// searches with a name, they stand among the shelves. only for this device
const KEY = 'saved-searches';
export function loadSearches() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(saved) ? saved.filter((one) => typeof one?.name === 'string' && typeof one.query === 'string') : [];
  } catch {
    return [];
  }
}
// the same name = the new search takes the place of the old one
export function saveSearch(name, query) {
  const next = [...loadSearches().filter((one) => one.name !== name), { name, query }];
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
export function forgetSearch(name) {
  const next = loadSearches().filter((one) => one.name !== name);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
