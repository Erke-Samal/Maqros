// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { speedOf, swiped } from '../src/reader/swipe.js';

const WIDTH = 390;

test('a light push and a sharp one turn one page', () => {
  assert.equal(swiped(-40, -0.5, WIDTH), -1);
  assert.equal(swiped(300, 3, WIDTH), 1);
});
test('a slow long move turns the page, a slow short one does not', () => {
  assert.equal(swiped(150, 0.05, WIDTH), 1);
  assert.equal(swiped(60, 0.05, WIDTH), 0);
});
test('a touch that slipped turns nothing', () => assert.equal(swiped(15, 2, WIDTH), 0));
test('the finger went back: the page stays', () => assert.equal(swiped(200, -0.4, WIDTH), 0));
test('the speed is of the last moment, not of the whole move', () => {
  assert.equal(speedOf([{ at: 0, t: 0 }, { at: 200, t: 100 }, { at: 200, t: 400 }, { at: 200, t: 450 }], 460), 0);
  assert.equal(speedOf([{ at: 0, t: 0 }, { at: 40, t: 40 }]), 1);
  assert.equal(speedOf([{ at: 5, t: 0 }]), 0);
});
