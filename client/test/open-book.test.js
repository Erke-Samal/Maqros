// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { coverScale, pageFrom } from '../src/utils/openBook.js';

test('the page starts exactly on the cover', () => {
  assert.equal(pageFrom({ left: 100, top: 50, width: 150, height: 225 }, 1500, 900), 'translate(100px, 50px) scale(0.1, 0.25)');
});

test('a cover never grows beyond its own pixels', () => {
  const box = { width: 150 };
  assert.equal(coverScale(box, 540, 1), 1.12);
  assert.equal(coverScale(box, 160, 1), 160 / 150);
  assert.equal(coverScale(box, 100, 2), 1);
  assert.equal(coverScale(box, 0, 1), 1.12); // a drawn cover has no picture
});
