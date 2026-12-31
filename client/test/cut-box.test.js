// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { SMALLEST, around, boxOf, gripAt, moved } from '../src/reader/cutBox.js';

const box = { left: 100, top: 100, right: 300, bottom: 200 };
const limits = { left: 0, top: 0, right: 400, bottom: 400 };

test('a press takes the corner, the side, the frame or nothing', () => {
  assert.equal(gripAt(box, [95, 110], 24), 'nw');
  assert.equal(gripAt(box, [200, 215], 24), 's');
  assert.equal(gripAt(box, [310, 150], 24), 'e');
  assert.equal(gripAt(box, [200, 150], 24), 'move');
  assert.equal(gripAt(box, [30, 150], 24), null);
  assert.equal(gripAt({ left: 0, top: 0, right: 24, bottom: 24 }, [12, 12], 24), 'move');
});

test('the frame stays on the screen and never gets too small', () => {
  assert.deepEqual(moved(box, 'move', [500, -500], limits), { left: 200, top: 0, right: 400, bottom: 100 });
  assert.deepEqual(moved(box, 'se', [20, 30], limits), { left: 100, top: 100, right: 320, bottom: 230 });
  assert.equal(moved(box, 'w', [900, 0], limits).left, 300 - SMALLEST);
  assert.equal(moved(box, 'n', [0, -900], limits).top, 0);
  // a whole page can be bigger than the window, it does not jump
  const page = { left: -50, top: -50, right: 500, bottom: 500 };
  assert.deepEqual(moved(page, 'move', [0, 0], limits), page);
});

test('a frame is drawn in any direction, a press makes one inside of the page', () => {
  assert.deepEqual(boxOf([30, 5], [10, 20]), { left: 10, top: 5, right: 30, bottom: 20 });
  const made = around([0, 0], { left: 0, top: 0, right: 100, bottom: 200 });
  assert.deepEqual(made, { left: 0, top: 0, right: 70, bottom: 50 });
});
