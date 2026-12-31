// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { biggest, partOf } from '../src/reader/cut.js';

const left = { left: 0, top: 0, right: 100, bottom: 200 };
const right = { left: 100, top: 0, right: 200, bottom: 200 };

test('a rectangle over two pages belongs to the page that has most of it', () => {
  const found = biggest([{ index: 0, box: left }, { index: 1, box: right }], { left: 80, top: 50, right: 150, bottom: 100 });
  assert.equal(found.index, 1);
  assert.deepEqual(partOf(found.box, found.cut), { x: 0, y: 0.25, width: 0.5, height: 0.25 });
});

test('a rectangle outside of the pages gives nothing', () => {
  assert.equal(biggest([{ index: 0, box: left }], { left: 300, top: 0, right: 320, bottom: 20 }), null);
  assert.equal(biggest([], left), null);
});
