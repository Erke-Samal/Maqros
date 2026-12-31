// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { isLive, timeOf, wayOf } from '../src/reader/turns.js';
import { loadHabits } from '../src/reader/habits.js';

test('the old page goes where the reader expects it', () => {
  assert.deepEqual([wayOf('side', 1), wayOf('side', -1), wayOf('side', 1, true), wayOf('side', -1, true)], ['left', 'right', 'right', 'left']);
  assert.deepEqual([wayOf('up', 1), wayOf('up', -1), wayOf('up', 1, true)], ['up', 'down', 'up']);
});

test('a page follows the finger only when it slides to a side', () => {
  assert.equal(isLive({ pages: 'slide', way: 'side' }), true);
  assert.equal(isLive({ pages: 'slide', way: 'up' }), false);
  assert.equal(isLive({ pages: 'leaf', way: 'side' }), false);
});

test('the pace changes the time, and no turn takes no time', () => {
  assert.ok(timeOf('leaf', 'quick') < timeOf('leaf', 'usual') && timeOf('leaf', 'usual') < timeOf('leaf', 'calm'));
  assert.equal(timeOf('none', 'usual'), 0);
});

test('who has switched the sliding off before still has pages without motion', () => {
  const put = (habits) => { globalThis.localStorage = { getItem: () => JSON.stringify(habits) }; };
  put({ shift: false });
  assert.equal(loadHabits().pages, 'none');
  put({ shift: true });
  assert.equal(loadHabits().pages, 'slide');
  put({ shift: false, pages: 'leaf' });
  assert.equal(loadHabits().pages, 'leaf');
  delete globalThis.localStorage;
});
