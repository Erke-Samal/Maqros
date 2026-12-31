// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { findSeen, wantedNow } from '../src/reader/useTranslation.js';

// a node is its number here, and the page goes from one number to another
const paragraphs = ['aaa', 'bbb', 'ccc', 'ddd'].map((text, i) => ({ text, first: i, last: i }));
const page = (from, to) => ({ comparePoint: (node) => (node < from ? -1 : node > to ? 1 : 0) });

test('the paragraphs on the page and a little after it', () => {
  assert.deepEqual(findSeen(paragraphs, page(1, 2)), [1, 2]);
  assert.deepEqual(findSeen(paragraphs, page(0, 9)), [0, 3]);
  assert.equal(findSeen(paragraphs, page(7, 8)), null); // a picture after the text
  assert.equal(findSeen(paragraphs, { comparePoint: () => { throw new Error('another document'); } }), null);
  assert.deepEqual(wantedNow(paragraphs, [1, 1], 1).map((one) => one.text), ['bbb', 'ccc']);
  assert.deepEqual(wantedNow(paragraphs, [1, 1], 100).map((one) => one.text), ['bbb', 'ccc', 'ddd']);
});

test('a paragraph that is already translated is found by its translation', () => {
  const shown = paragraphs.map((one, i) => ({ ...one, first: 99, last: 99, shown: { first: i, last: i, length: 3 } }));
  assert.deepEqual(findSeen(shown, page(1, 2)), [1, 2]);
});
