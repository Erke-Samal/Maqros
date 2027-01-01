// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { History } from '../public/foliate-js/history.js';
import { backName } from '../src/utils/reference.js';

// a reader: `place` is what is on the screen, `history` is behind the button
function reader(first) {
  const history = new History();
  const book = { history, place: first, jump(place, state = place) { book.place = place; history.pushState(state); } };
  book.turn = (place) => { book.place = place; history.replaceState(place); };
  history.getPlace = () => book.place;
  history.addEventListener('popstate', ({ detail }) => { book.returned = detail.state; });
  history.pushState(first);
  return book;
}

test('the button knows the place it leads to, also after some pages were turned', () => {
  const book = reader('chapter 1');
  assert.equal(book.history.before, undefined);
  book.turn('chapter 2');
  book.jump('chapter 9');
  assert.equal(book.history.before, 'chapter 2');
  book.turn('chapter 10');
  assert.equal(book.history.before, 'chapter 2');
  book.jump('notes');
  assert.equal(book.history.before, 'chapter 10');
  book.history.back();
  assert.equal(book.returned, 'chapter 10');
  assert.equal(book.history.before, 'chapter 2');
});

test('one pull of the slider is one jump', () => {
  const book = reader('20%');
  for (const part of [0.3, 0.5, 0.8]) book.jump(`${part * 100}%`, { fraction: part, pull: 1 });
  assert.equal(book.history.before, '20%');
  book.jump('90%', { fraction: 0.9, pull: 2 });
  assert.equal(book.history.before, '80%');
  book.history.back();
  assert.deepEqual(book.returned, { fraction: 0.8, pull: 1 });
  book.history.back();
  assert.equal(book.returned, '20%');
  assert.equal(book.history.canGoBack, false);
});

test('the engine can move the page a little in the middle of a pull', () => {
  const book = reader('20%');
  book.jump('30%', { fraction: 0.3, pull: 1 });
  book.turn('31%');
  book.jump('40%', { fraction: 0.4, pull: 1 });
  book.history.back();
  assert.equal(book.returned, '20%');
});

test('the button says the chapter, in the same chapter it says the page', () => {
  const before = { chapter: 'Chapter II', page: '45', percent: 12 };
  assert.equal(backName(before, { chapter: 'Chapter VII' }), 'Chapter II');
  assert.equal(backName(before, { chapter: 'Chapter II' }), 'page 45');
  assert.equal(backName({ ...before, page: '' }, { chapter: 'Chapter II' }), '12%');
  assert.equal(backName({ percent: 0 }, { chapter: 'Chapter II' }), '0%');
  assert.equal(backName(undefined, { chapter: 'Chapter II' }), '');
});
