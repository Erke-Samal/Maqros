// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { plateOf } from '../src/utils/unfold.js';

const box = (left, top, width, height) => ({ left, top, width, height });
// where the pressed window is on the screen
const seen = (from, to) => {
  const { x, y, across, down } = plateOf(from, to);
  return box(to.left + x, to.top + y, Math.round(to.width * across), Math.round(to.height * down));
};

test('a window begins exactly on its button', () => {
  const button = box(340, 10, 40, 40);
  for (const to of [box(20, 60, 360, 500), box(0, 400, 392, 388), box(100, 0, 300, 300)]) assert.deepEqual(seen(button, to), button);
});

test('a button wider than its window gives its middle', () => {
  assert.deepEqual(seen(box(0, 100, 400, 50), box(300, 200, 100, 300)), box(150, 100, 100, 50));
});
