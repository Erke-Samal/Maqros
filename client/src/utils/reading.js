// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// new, being read or finished. only the reader says that a book is finished: there can be notes and an index
// after the text, and a book can be left earlier

export const isReading = (book) => Boolean(book.position) && !book.finished;
export const isUnread = (book) => !book.position && !book.finished;

// the last page is on the screen. the fraction of a place is the end of what is shown.
// open = the numbers of the pages of a fixed layout: of two pages the place is only the left one
export function isAtEnd(place, open = []) {
  if (!place) return false;
  return place.fraction > 0.9999 || (open.length > 0 && Math.max(...open) >= place.section.total - 1);
}

// the reader came to the last page by turning pages. a jump over many of them only looks what is there
export function isReached(before, now) {
  if (!before || before.isLast || !now.isLast) return false;
  return now.section.current - before.section.current <= 2 || now.fraction - before.fraction < 0.05;
}
