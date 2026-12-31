// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { around, commonBox, contentBox } from '../public/crop.js';

// a page of 100 x 200 with rectangles [x, y, width, height, light]
function page(paper, ...shapes) {
  const data = new Uint8ClampedArray(100 * 200 * 4).fill(paper);
  for (const [x, y, width, height, light] of shapes) {
    for (let row = y; row < y + height; row++) data.fill(light, (row * 100 + x) * 4, (row * 100 + x + width) * 4);
  }
  return { data, width: 100, height: 200 };
}

test('finds the text and does not see dust', () => {
  assert.deepEqual(contentBox(page(255, [20, 30, 60, 100, 0], [3, 5, 1, 1, 0])), [0.2, 0.15, 0.8, 0.65]);
  assert.deepEqual(contentBox(page(215, [20, 30, 60, 100, 60], [0, 0, 10, 200, 200])), [0.2, 0.15, 0.8, 0.65], 'dark paper with a shadow');
  assert.deepEqual(contentBox(page(10, [50, 100, 10, 10, 250])), [0.5, 0.5, 0.6, 0.55], 'white on black');
  assert.equal(contentBox(page(255)), null);
});

test('one strange page does not change the box of all pages', () => {
  const usual = [0.2, 0.1, 0.8, 0.9];
  assert.deepEqual(commonBox([usual, usual, [0, 0, 1, 1], usual, usual]), usual);
  assert.deepEqual(commonBox([usual]), usual);
  assert.deepEqual(around(usual, [0.3, 0.05, 0.95, 0.5]), [0.2, 0.05, 0.95, 0.9]);
});
