// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { insideOf, marginOf } from '../src/utils/coverLook.js';
import { linesOf } from '../src/utils/coverTitle.js';

const width = (text) => text.length; // every letter is as wide as 1

test('a title goes into lines that fit', () => {
  assert.deepEqual(linesOf('The Time Machine', width, 8, 7), ['The Time', 'Machine']);
  assert.deepEqual(linesOf('  ', width, 8, 7), []);
});

test('a word that is longer than the cover is divided by syllables', () => {
  const lines = linesOf('Достопримечательность', width, 12, 7);
  assert.ok(lines.length > 1 && lines.every((line) => line.length <= 12), lines.join('|'));
  assert.equal(lines.map((line) => line.replace(/-$/, '')).join(''), 'Достопримечательность');
});

test('what does not fit ends with dots', () => {
  assert.deepEqual(linesOf('one two three four', width, 5, 2), ['one', 'two…']);
});

test('a cover of any form stands whole in the middle', () => {
  assert.deepEqual(insideOf({ width: 200, height: 300 }, 512, 24), { x: 101.33, y: 24, width: 309.33, height: 464 });
  assert.deepEqual(insideOf({ width: 1400, height: 1400 }, 512, 24), { x: 24, y: 24, width: 464, height: 464 });
});

test('a square cover fills the whole picture, without a strip of another color', () => {
  assert.deepEqual(insideOf({ width: 1400, height: 1400 }, 512, marginOf({ width: 1400, height: 1400 }, 24)), { x: 0, y: 0, width: 512, height: 512 });
  assert.equal(marginOf({ width: 600, height: 590 }, 24), 0);
  assert.equal(marginOf({ width: 200, height: 300 }, 24), 24);
});
