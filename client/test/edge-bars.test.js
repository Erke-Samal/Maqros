// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { barsAfter } from '../src/reader/edgeBars.js';

test('the mouse at the edge calls the bars, and they go away with it', () => {
  assert.equal(barsAfter(false, { far: 10 }), 'edge');
  assert.equal(barsAfter('edge', { far: 80 }), 'edge');
  assert.equal(barsAfter('edge', { far: 200 }), false);
});

test('the bars that a click has called stay', () => {
  assert.equal(barsAfter(true, { far: 10 }), true);
  assert.equal(barsAfter(true, { far: 200 }), true);
});

test('over the side panel the bars do not come, they would cover its tabs', () => {
  assert.equal(barsAfter(false, { far: 10, onPanel: true }), false);
  assert.equal(barsAfter('edge', { far: 10, onPanel: true }), false);
});
