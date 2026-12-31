// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPageCount } from '../src/reader/pageCount.js';

const kept = new Map();
globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };

test('the pages of a book are counted one after another, the way back finds the same page', () => {
  const count = createPageCount('a', [100, 15000, 15000]);
  const seen = [0, 1, 2, 3, 4].map((page) => count.at('look', 1, page / 5, 1 / 5).number);
  assert.deepEqual(seen, [2, 3, 4, 5, 6]);
  assert.equal(count.at('look', 1, 0, 1 / 5).total, 11);
  const { index, part } = count.find(4);
  assert.equal(count.at('look', index, Math.floor(part * 5) / 5, 1 / 5).number, 4);
});

test('the end of a scrolled book is its last page', () => {
  const count = createPageCount('b', [10000]);
  const size = 1 / 6.5; // the last page is half empty
  assert.deepEqual(count.at('look', 0, 1 - size, size), { number: 7, total: 7 });
  assert.equal(count.at('look', 0, 0, size).number, 1);
});
