// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { placeOf, savePlace } from '../src/utils/lastPlace.js';

test('the chapter is not shown when the book was read further on another device', () => {
  const kept = {};
  globalThis.localStorage = { getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } };
  savePlace('a', { chapter: ' Five ', minutes: 83.4, progress: 0.31 });
  assert.deepEqual([placeOf({ id: 'a', progress: 0.3101 }).chapter, placeOf({ id: 'a', progress: 0.3101 }).minutes], ['Five', 83]);
  assert.deepEqual(placeOf({ id: 'a', progress: 0.8 }), { chapter: '', minutes: null });
  kept['last-places'] = JSON.stringify([{ id: 'a', chapter: 'Old', minutes: 5 }]); // saved before the percent was there
  assert.equal(placeOf({ id: 'a', progress: 0.31 }).chapter, '');
});
