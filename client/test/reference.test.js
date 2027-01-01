// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTexts } from '../src/i18n/index.js';
import { placeName, quoteWithSource } from '../src/utils/reference.js';

test('a quote names its book and its place', () => {
  setTexts('en');
  const pdf = { title: 'Calculus Made Easy', author: 'Thompson S. P.', format: 'pdf', publisher: 'Macmillan', year: 1914 };
  assert.equal(quoteWithSource({ quote: ' What one fool can do ', position: 'epubcfi(/6/24!/4:10)', chapter: 'Prologue' }, pdf),
    '“What one fool can do” (Thompson S. P. Calculus Made Easy. Macmillan, 1914. p. 12)');
  assert.equal(quoteWithSource({ quote: 'Curiouser', position: 'epubcfi(/6/8!/4/2)', chapter: 'Chapter II' }, { title: 'Alice', author: null, format: 'epub' }), '“Curiouser” (Alice. Chapter II)');
  assert.equal(quoteWithSource({ quote: 'Alone', bookTitle: 'Gone' }, null), '“Alone” (Gone)');
});

test('the page of the printed book is what a paper needs', () => {
  setTexts('en');
  const book = { title: 'Alice', author: 'Lewis Carroll', format: 'epub' };
  assert.equal(quoteWithSource({ quote: 'Curiouser', position: 'epubcfi(/6/8!/4/2)', chapter: 'Chapter II', page: '15' }, book), '“Curiouser” (Lewis Carroll. Alice. p. 15)');
  const pdf = { title: 'Calculus', author: null, format: 'pdf' };
  assert.equal(quoteWithSource({ quote: 'x', position: 'epubcfi(/6/24)', chapter: 'Page xii', page: 'xii' }, pdf), '“x” (Calculus. p. xii)');
});

test('a note says its chapter and its page, but not the same page twice', () => {
  setTexts('en');
  assert.equal(placeName({ chapter: 'Chapter II', page: '15' }), 'Chapter II · page 15');
  assert.equal(placeName({ chapter: 'Chapter II', page: null }), 'Chapter II');
  assert.equal(placeName({ chapter: null, page: '15' }), 'page 15');
  assert.equal(placeName({ chapter: 'Page xii', page: 'xii' }), 'Page xii');
  assert.equal(placeName({}), '');
});
