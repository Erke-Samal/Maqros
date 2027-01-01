// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadHabits, windowLight } from '../src/reader/habits.js';

test('without a choice of the reader the screen is as bright as the phone wants', () => {
  assert.equal(windowLight(loadHabits()), -1); // so says Android: the window has no wish
});

test('the light goes from almost nothing to everything, and the dark end has the smaller steps', () => {
  const at = (light) => windowLight({ light });
  assert.equal(at(100), 1);
  assert.ok(at(1) > 0); // 0 could switch the light of the screen off
  assert.ok(at(20) - at(10) < at(90) - at(80));
  for (let light = 2; light <= 100; light += 1) assert.ok(at(light) >= at(light - 1));
});

test('a broken number does not make the screen dark', () => {
  for (const light of ['50', NaN, -5, 0, 1000, undefined]) assert.equal(windowLight({ light }), -1, String(light));
});
