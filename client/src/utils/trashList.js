// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the things in the trash as one list
const SOON = 2; // days

const nameOf = ({ kind, id }) => `${kind} ${id}`;

// how many go away soon and were not in a message yet. told = their names, and nothing of what has left the trash
export function lastDays(items, told) {
  const soon = items.filter(({ daysLeft }) => daysLeft !== null && daysLeft <= SOON).map(nameOf);
  return { fresh: soon.filter((name) => !told.includes(name)).length, told: soon };
}

// the ones with the least time first
export const oneList = (books, things) =>
  [...books.map((book) => ({ ...book, kind: 'book', text: book.title, book: book.author })), ...things]
    .sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity));
