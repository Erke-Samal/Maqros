// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WHOLE, endingOf, fitted, keepIn, mostZoom, zoomAt } from '../src/reader/picture.js';

const box = { width: 400, height: 800 };
const bytes = (text) => new TextEncoder().encode(text);

test('a big picture is made smaller to fit, a small one grows only twice, a drawing fills the window', () => {
  assert.deepEqual(fitted({ width: 1600, height: 800 }, box), { width: 400, height: 200 });
  assert.deepEqual(fitted({ width: 50, height: 60 }, box), { width: 100, height: 120 });
  assert.deepEqual(fitted({ width: 50, height: 60, sharp: true }, box), { width: 400, height: 480 });
});

test('a big picture can be zoomed further than its own points', () => {
  assert.equal(mostZoom({ width: 100, height: 100 }, box), 6);
  assert.equal(mostZoom({ width: 4000, height: 100 }, box), 40);
});

test('the point under the finger stays where it is', () => {
  const point = { x: 100, y: -50 };
  const next = zoomAt(WHOLE, 2, point, 6);
  assert.deepEqual(next, { zoom: 2, x: -100, y: 50 });
  assert.deepEqual(zoomAt(next, 1, point, 6), WHOLE);
  assert.equal(zoomAt(WHOLE, 50, point, 6).zoom, 6);
  assert.equal(zoomAt(WHOLE, 0.2, point, 6).zoom, 1);
});

test('a picture never leaves an empty place in the window', () => {
  const size = { width: 400, height: 200 };
  assert.deepEqual(keepIn({ zoom: 2, x: 900, y: 90 }, size, box), { zoom: 2, x: 200, y: 0 });
  assert.deepEqual(keepIn({ zoom: 2, x: -900, y: 0 }, size, box), { zoom: 2, x: -200, y: 0 });
});

test('the ending of the file comes from its bytes, not from what the book says', () => {
  assert.equal(endingOf(Uint8Array.of(0xff, 0xd8, 0xff), 'image/png'), 'jpg');
  assert.equal(endingOf(Uint8Array.of(0x89, 0x50, 0x4e, 0x47), 'image/jpeg'), 'png');
  assert.equal(endingOf(bytes('GIF89a')), 'gif');
  assert.equal(endingOf(bytes('RIFF1234WEBPVP8 ')), 'webp');
  assert.equal(endingOf(bytes('<?xml version="1.0"?><svg/>')), 'svg');
});
