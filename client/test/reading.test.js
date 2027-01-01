// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { isAtEnd, isReached, isReading, isUnread } from '../src/utils/reading.js';

test('a book is new, being read or finished, and only the reader finishes it', () => {
  const kinds = (book) => [isUnread(book), isReading(book), Boolean(book.finished)];
  assert.deepEqual(kinds({ position: null, progress: 0, finished: false }), [true, false, false]);
  assert.deepEqual(kinds({ position: 'x', progress: 0.4, finished: false }), [false, true, false]);
  assert.deepEqual(kinds({ position: 'x', progress: 1, finished: false }), [false, true, false]);
  assert.deepEqual(kinds({ position: 'x', progress: 0.9, finished: true }), [false, false, true]);
  assert.deepEqual(kinds({ position: null, progress: 0, finished: true }), [false, false, true]); // on paper
});

test('the last page of a book', () => {
  const section = { current: 3, total: 10 };
  assert.equal(isAtEnd({ fraction: 1, section }), true); // the notes after the text are not counted
  assert.equal(isAtEnd({ fraction: 0.99999999, section }), true);
  assert.equal(isAtEnd({ fraction: 0.999, section }), false); // a page before the end of a thick book
  assert.equal(isAtEnd({ fraction: Number.NaN, section }), false);
  assert.equal(isAtEnd(null), false);
  // two pages of a pdf: the place is the left one
  assert.equal(isAtEnd({ fraction: 0.9, section: { current: 8, total: 10 } }, [8, 9]), true);
  assert.equal(isAtEnd({ fraction: 0.8, section: { current: 6, total: 10 } }, [6, 7]), false);
  assert.equal(isAtEnd({ fraction: 0.9, section: { current: 8, total: 10 } }, []), false);
});

test('the end is reached by reading, not by a jump and not by opening the book there', () => {
  const at = (fraction, current, isLast = false) => ({ fraction, isLast, section: { current, total: 10 } });
  assert.equal(isReached(at(0.98, 9), at(1, 9, true)), true);
  assert.equal(isReached(at(0.8, 8), at(1, 9, true)), true); // the last chapter is one page
  assert.equal(isReached(at(0.96, 4), at(1, 9, true)), true); // a quick scroll over short pages
  assert.equal(isReached(null, at(1, 9, true)), false); // the book was opened here
  assert.equal(isReached(at(0.3, 2), at(1, 9, true)), false); // from the contents
  assert.equal(isReached(at(1, 9, true), at(1, 9, true)), false); // the window has got another size
  assert.equal(isReached(at(0.97, 9), at(0.98, 9)), false);
});
