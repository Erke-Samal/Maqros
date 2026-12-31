// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what Ctrl K shows. without letters: the last books and the pages. a name that starts with the letters goes first
import { looksLike, plain } from './spelling.js';

const BOOKS = 6;
const NOTES = 5;

// 0 = starts with it, 1 = a word starts with it, 2 = somewhere inside, -1 = no
function rank(title, more, words) {
  const name = plain(title);
  const all = `${name} ${plain(more)}`;
  if (!words.every((word) => all.includes(word))) return -1;
  if (name.startsWith(words[0])) return 0;
  return ` ${all}`.includes(` ${words[0]}`) ? 1 : 2;
}

function closest(list, words, count) {
  if (!words.length) return list.slice(0, count);
  return list
    .map((one) => [rank(one.title, one.more, words), one])
    .filter(([place]) => place >= 0)
    .sort(([a], [b]) => a - b) // stable: equal ones stay in their order, last opened first
    .slice(0, count)
    .map(([, one]) => one);
}

function alike(list, words, count) {
  const checks = words.map(looksLike);
  return list.filter((one) => checks.every((check) => check(`${one.title} ${one.more ?? ''}`))).slice(0, count);
}

export function findJumps(text, { books, notes, places, commands = [] }) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const toBook = (book) => ({ to: `/read/${book.id}`, icon: 'library', title: book.title, more: book.author });
  const toNote = (note) => ({
    id: note.id,
    icon: 'note',
    title: (note.text || note.question || note.quote || '').slice(0, 160),
    more: note.bookTitle,
    to: note.ebookId && note.position ? `/read/${note.ebookId}?at=${encodeURIComponent(note.position)}` : `/notes?note=${note.id}`,
  });
  const everything = [...books.map(toBook), ...places, ...commands, ...notes.map(toNote)];
  // almost right words only when there is nothing better
  const isFound = everything.some((one) => one.title && rank(one.title, one.more, words) >= 0);
  const best = (list, count) => (isFound || !words.length ? closest(list, words, count) : alike(list, words, count));
  const group = (name, list) => list.map((one) => ({ ...one, group: name }));
  return [
    ...group('books', best(books.map(toBook), BOOKS)),
    ...group('places', best(places, places.length)),
    ...group('commands', best(commands, commands.length)),
    ...group('notes', words.length ? best(notes.map(toNote).filter((note) => note.title), NOTES) : []),
  ];
}
