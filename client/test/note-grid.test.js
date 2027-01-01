// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardRows, ROW } from '../src/utils/cardRows.js';

test('a card takes only the rows of its own height and of the space under it', () => {
  assert.equal(cardRows(100, 14) * ROW, 114);
  assert.equal(cardRows(40, 14) * ROW, 54);
});

test('a card never lies on the next one', () => {
  for (const height of [1, 77.3, 78, 133.51, 900.01]) {
    const space = cardRows(height, 14) * ROW - height;
    assert.ok(space >= 14 && space < 14 + ROW, `${height}: ${space}`);
  }
});

test('a card that is not drawn yet takes one row', () => {
  assert.equal(cardRows(0, 14), 1);
});
