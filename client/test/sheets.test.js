// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { goesAway, speedOf, timeAway } from '../src/utils/sheets.js';

test('a sheet goes away when it is moved far or fast', () => {
  assert.equal(goesAway(120, 0), true);
  assert.equal(goesAway(30, 0.9), true);
  assert.equal(goesAway(30, 0.1), false);
  assert.equal(goesAway(4, 2), false); // only a press
});

test('a low sheet goes away sooner than a high one', () => {
  assert.equal(goesAway(60, 0, 150), true);
  assert.equal(goesAway(60, 0, 600), false);
});

test('one shaking move at the end does not decide the speed', () => {
  const down = [0, 20, 40, 60, 80].map((at) => ({ y: at, at }));
  assert.equal(speedOf(down, 80), 1);
  assert.ok(speedOf([...down, { y: 79, at: 81 }], 81) > 0.9);
  assert.equal(speedOf(down, 400), 0); // it stood still
});

test('a thrown sheet goes on as fast as the finger, but not longer than a moment', () => {
  assert.ok(timeAway(300, 3) < timeAway(300, 1.5));
  assert.equal(timeAway(600, 0), 260);
  assert.equal(timeAway(1, 5), 120);
});
