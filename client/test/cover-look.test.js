// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { authorAndTitle, cleanAuthor, cleanTitle } from '../src/utils/bookFiles.js';
import { isBlank, isContents, isCoverSize, isTextPage, marksOf, titleScore } from '../src/utils/coverLook.js';

// paint(x, y) gives [r, g, b]
function page(paint, width = 220, height = 310) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set([...paint(i % width, Math.floor(i / width)), 255], i * 4);
  return marksOf({ data, width, height });
}
const white = [255, 255, 255];
const black = [20, 20, 20];

test('an empty sheet is blank', () => assert.ok(isBlank(page(() => white))));
test('rows of letters are a page of text', () => {
  const text = page((x, y) => (y > 30 && y < 280 && y % 10 < 5 && x > 20 && x < 200 && (x * 7 + y) % 5 < 2 ? black : white));
  assert.ok(isTextPage(text) && !isBlank(text));
});
test('a title page and a picture are not a page of text', () => {
  assert.ok(!isTextPage(page((x, y) => (((y > 60 && y < 80) || (y > 200 && y < 210)) && x % 3 ? black : white))));
  assert.ok(!isTextPage(page((x, y) => [x, y % 256, 120])));
});
test('a contents page is known by its word or its dots', () => {
  assert.ok(isContents('Contents 1 Introduction 5'));
  assert.ok(isContents('  Оглавление\nГлава 1'));
  assert.ok(isContents('One ..... 3 Two ..... 9 Three ..... 14 Four ..... 21'));
  assert.ok(!isContents('Contented people'));
  assert.ok(!isContents('Calculus Made Easy'));
  assert.ok(!isContents(null));
});
test('a wide banner and a tiny logo are not covers', () => {
  assert.ok(isCoverSize({ width: 600, height: 900 }, true));
  assert.ok(!isCoverSize({ width: 900, height: 200 }));
  assert.ok(!isCoverSize({ width: 40, height: 60 }));
});
test('the title page names the book', () => {
  const title = 'Calculus Made Easy, 2nd Edition';
  assert.equal(titleScore('This is ISBN 1', { lines: 9 }, title), 0);
  assert.ok(titleScore('CALCULUS MADE EASY by F.R.S.', { lines: 9 }, title) > titleScore('CALCULUS MADE EASY', { lines: 1 }, title));
  assert.ok(titleScore('CALCULUS MADE EASY', { lines: 1 }, title) > titleScore('Macmillan, London', { lines: 9 }, title));
});
test('names of sites and of nobody go away', () => {
  assert.equal(cleanTitle('Dune (z-library.sk, 1lib.sk)'), 'Dune');
  assert.equal(cleanTitle('Мастер и Маргарита [www.rulit.me]'), 'Мастер и Маргарита');
  assert.equal(cleanTitle('The Project Gutenberg eBook #33283: Calculus Made Easy'), 'Calculus Made Easy');
  assert.equal(cleanTitle('Node.js in Action'), 'Node.js in Action');
  assert.equal(cleanTitle('The Pirate Library'), 'The Pirate Library');
  assert.equal(cleanAuthor('Unknown'), '');
  assert.equal(cleanAuthor('неизвестный автор'), '');
  assert.equal(cleanAuthor('Frank Herbert'), 'Frank Herbert');
  assert.deepEqual(authorAndTitle('Dune -- Frank Herbert -- New York, 1965 -- Chilton -- 0123abc'), { author: 'Frank Herbert', title: 'Dune' });
});
