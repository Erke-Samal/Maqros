// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one list out of the answers of several sites. a book that two sites know is one row with the covers and the words of both
import { isSameBook, isSameTitle, nameWords } from './sameBook.js';

export const SOURCES = { google: 'Google Books', apple: 'Apple Books', fantlab: 'FantLab', anilist: 'AniList', openlibrary: 'Open Library' };
const GOOD = 75; // likeness of 100, as in finder.rs
const MANY_GENRES = 5;
const MANY_TEXTS = 4; // descriptions that are asked for before the longest is taken

// who is the best at what
const COVERS = ['apple', 'google', 'anilist', 'openlibrary', 'fantlab'];
const GENRES = ['anilist', 'apple', 'google', 'openlibrary'];
const FIRST_YEARS = ['fantlab', 'anilist', 'openlibrary']; // the others know only the year of an edition

const inOrder = (parts, order) => order.flatMap((source) => parts.filter((part) => part.source === source));
// a book without an author joins by its title, but it does not bring books of different authors together
const belongs = (part, { title, author, parts }) => (part.author && author ? parts.some((other) => isSameBook(other, part)) : isSameTitle({ title }, part));

// books = [{ id, title, author, like, parts }], a part = one book of one site
export function addFound(books, found) {
  const all = books.map((book) => ({ ...book, parts: [...book.parts] }));
  for (const part of found) {
    const same = all.find((book) => belongs(part, book));
    if (!same) all.push({ id: part.id, title: part.title, author: part.author, like: part.like, parts: [part] });
    else {
      same.parts.push(part);
      same.author ??= part.author;
      same.like = Math.max(same.like, part.like);
    }
  }
  return all;
}

const isSure = ({ like }) => like >= GOOD;

// other books of this name and other books of this author are only for a question that nobody knows the answer to
export function firstRows(books, most) {
  const sure = books.filter(isSure);
  return (sure.length ? sure : books).slice(0, most);
}

export const surestFirst = (books) => [...books.filter(isSure), ...books.filter((book) => !isSure(book))];

// editions that a site has under the same title have more covers to choose from
export const otherCovers = (books, book) => books.filter((other) => other !== book && other.like >= Math.min(book.like, GOOD) && isSameTitle(book, other)).flatMap(coversOf);

const rank = ({ like, parts }) => like + (parts.some((part) => part.hasCover) ? 8 : 0) + Math.min(new Set(parts.map((part) => part.source)).size, 4) * 2;

const count = (text, letters) => (text.match(letters) ?? []).length;
const isCyrillic = (text) => count(text, /\p{Script=Cyrillic}/gu) > count(text, /\p{Script=Latin}/gu);

// the sites write a name in different ways and in different letters, the row has the one that is closest to the question
function named(book, title, author) {
  const close = (part) => (nameWords(part.title) === nameWords(title) ? 2 : 0) + (nameWords(part.author) === nameWords(author) ? 1 : 0);
  const parts = book.parts.toSorted((a, b) => close(b) - close(a) || b.like - a.like);
  const { title: name } = parts[0];
  const found = parts.find((part) => part.author)?.author ?? null;
  // "Lewis Carroll" does not become "Льюис Кэрролл", it is the same person
  const isOther = found && isCyrillic(found) !== isCyrillic(author) && isSameBook({ title: name, author }, { title: name, author: found });
  return { ...book, parts, title: name, author: isOther ? author : found };
}

// asks all the sites at once. the first list comes when it is worth looking at, later answers do not move its rows.
// ask(source, title, author) = a promise of books, onBooks(books, names of the sites that still think)
export async function findEverywhere(ask, title, author, { onBooks = () => {}, soon = 1500, late = 4000, most = 25000 } = {}) {
  const waiting = new Set(Object.keys(SOURCES));
  const errors = [];
  let books = [];
  let shown = false;
  let over = false;
  let isSoon = false;
  const show = () => {
    books = books.map((book) => named(book, title, author));
    if (!shown) books.sort((a, b) => rank(b) - rank(a));
    shown = true;
    onBooks(books, [...waiting].map((source) => SOURCES[source]));
  };
  const look = () => {
    if (!over && (shown || !waiting.size || (isSoon && books.some(isSure)))) show();
  };
  const asks = [...waiting].map(async (source) => {
    try {
      const found = await ask(source, title, author);
      if (!over) books = addFound(books, found);
    } catch (err) {
      errors.push(err); // the others can still know the book
    }
    waiting.delete(source);
    look();
  });
  let end;
  const timers = [
    setTimeout(() => { isSoon = true; look(); }, soon),
    setTimeout(() => { if (books.length && !shown) show(); }, late),
  ];
  await Promise.race([Promise.all(asks), new Promise((resolve) => { end = setTimeout(resolve, most); })]);
  over = true;
  [...timers, end].forEach(clearTimeout);
  if (errors.length === asks.length) throw errors.find((err) => err.status !== 429) ?? errors[0];
  if (waiting.size || !shown) { // some were too slow
    waiting.clear();
    show();
  }
  return books;
}

export const coversOf = ({ parts }) => inOrder(parts, COVERS).filter((part) => part.hasCover).map((part) => part.id);
export const sourcesOf = ({ parts }) => Object.keys(SOURCES).filter((source) => parts.some((part) => part.source === source)).map((source) => SOURCES[source]);

export function yearOf({ parts }) {
  const first = inOrder(parts, FIRST_YEARS).find((part) => part.year);
  const years = parts.map((part) => part.year).filter(Boolean);
  return first?.year ?? (years.length ? Math.min(...years) : null);
}

export const genresOf = ({ parts }) => (inOrder(parts, GENRES).find((part) => part.genres.length)?.genres ?? []).slice(0, MANY_GENRES);

// null when the editions are in different languages
export function languageOf({ parts }) {
  const languages = new Set(parts.map((part) => part.language).filter(Boolean));
  return languages.size === 1 ? [...languages][0] : null;
}

// the longest description in the letters of the title. askAbout(id) = a promise of a text or null
export async function aboutOf({ title, parts }, askAbout, most = 8000) {
  const texts = parts.map((part) => part.about).filter(Boolean);
  const more = inOrder(parts, ['fantlab', 'google', 'openlibrary']).filter((part) => part.hasMore);
  // one of every site first, and then more of the same
  const first = more.filter((part, i) => more.findIndex((other) => other.source === part.source) === i);
  const asks = [...new Set([...first, ...more])].slice(0, MANY_TEXTS).map((part) => askAbout(part.id).then((text) => text && texts.push(text), () => {}));
  let end;
  await Promise.race([Promise.all(asks), new Promise((resolve) => { end = setTimeout(resolve, most); })]);
  clearTimeout(end);
  const own = texts.filter((text) => isCyrillic(text) === isCyrillic(title));
  return (own.length ? own : texts).toSorted((a, b) => b.length - a.length)[0] ?? null;
}

// what all the sites say about exactly this book, for many books nobody looks at the answers
export function sameOnly(books, book) {
  const parts = books.flatMap((one) => one.parts).filter((part) => isSameBook(book, part));
  return parts.length ? { title: book.title, author: book.author, parts } : null;
}
