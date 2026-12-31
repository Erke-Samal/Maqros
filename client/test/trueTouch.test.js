// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { hasMissed, rememberTouch } from '../src/utils/trueTouch.js';

test('a book opens only when the finger is on its cover', () => {
  const cover = {};
  const board = {};
  const link = { contains: (one) => one === cover };
  const press = (under, pointerType) => {
    globalThis.document = { elementFromPoint: () => under };
    rememberTouch({ pointerType, target: cover, clientX: 1, clientY: 1 }); // the element of the event is a wrong one
    return hasMissed(link);
  };
  assert.equal(press(cover, 'touch'), false);
  assert.equal(press(board, 'touch'), true);
  assert.equal(hasMissed(link), false, 'Enter on the keyboard, the touch before it is forgotten');
  assert.equal(press(board, 'mouse'), false, 'a mouse is exact');
});
