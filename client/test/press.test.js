// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { depthOf } from '../src/utils/press.js';

test('a small button goes down more than a wide row, under a mouse less than under a finger', () => {
  const [icon, button, row] = [44, 120, 360].map((size) => depthOf(size, true));
  assert.ok(icon < button && button < row && row < 1);
  assert.equal(icon, 0.88); // not smaller, however small the button is
  assert.equal(depthOf(0, true), 0.88);
  assert.ok(depthOf(44, false) > icon);
  // the edge under the pointer moves by not more than two pixels
  for (const size of [30, 44, 200, 800]) assert.ok((size * (1 - depthOf(size, false))) / 2 <= 2);
});
