// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTexts } from '../src/i18n/index.js';
import { quoteWithSource } from '../src/utils/reference.js';

test('a quote names its book and its place', () => {
  setTexts('en');
  const pdf = { title: 'Calculus Made Easy', author: 'Thompson S. P.', format: 'pdf', publisher: 'Macmillan', year: 1914 };
  assert.equal(quoteWithSource({ quote: ' What one fool can do ', position: 'epubcfi(/6/24!/4:10)', chapter: 'Prologue' }, pdf),
    '“What one fool can do” (Thompson S. P. Calculus Made Easy. Macmillan, 1914. p. 12)');
  assert.equal(quoteWithSource({ quote: 'Curiouser', position: 'epubcfi(/6/8!/4/2)', chapter: 'Chapter II' }, { title: 'Alice', author: null, format: 'epub' }), '“Curiouser” (Alice. Chapter II)');
  assert.equal(quoteWithSource({ quote: 'Alone', bookTitle: 'Gone' }, null), '“Alone” (Gone)');
});
