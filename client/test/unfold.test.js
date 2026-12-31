// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { originOf } from '../src/utils/unfold.js';

const box = (left, top, width, height) => ({ left, top, width, height });

test('a window grows from the point that is nearest to its button', () => {
  // the button is over the right corner
  assert.deepEqual(originOf(box(340, 10, 40, 40), box(20, 60, 400, 500)), { x: 0.85, y: 0 });
  // under it on the left
  assert.deepEqual(originOf(box(0, 700, 40, 40), box(100, 100, 300, 300)), { x: 0, y: 1 });
  // the window covers the button
  assert.deepEqual(originOf(box(180, 280, 40, 40), box(100, 100, 200, 400)), { x: 0.5, y: 0.5 });
});
