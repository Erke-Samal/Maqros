// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { goesAway } from '../src/utils/sheets.js';

test('a sheet goes away when it is moved far or fast', () => {
  assert.equal(goesAway(120, 0), true);
  assert.equal(goesAway(30, 0.9), true);
  assert.equal(goesAway(30, 0.1), false);
  assert.equal(goesAway(4, 2), false); // only a press
});
