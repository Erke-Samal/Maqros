// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { paintedPart } from '../public/comic-look.js';

function page(color) {
  const [width, height] = [400, 560];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([...color(i % width, Math.floor(i / width)), 255], i * 4);
  return { data, width, height };
}
const yellow = [236, 224, 196];

test('a page of text is not a drawing, also on yellow paper', () => {
  const inside = (x, y) => x > 40 && x < 360 && y > 40 && y < 520;
  const text = page((x, y) => (inside(x, y) && y % 12 < 5 && x % 3 === 0 ? [30, 30, 30] : yellow));
  assert.ok(paintedPart(text) < 0.03, String(paintedPart(text)));
  assert.equal(paintedPart(page(() => yellow)), 0);
});

test('black and colored places make a drawing', () => {
  assert.ok(paintedPart(page((x, y) => (x > 200 && y > 200 && y < 420 ? [20, 20, 20] : [255, 255, 255]))) > 0.15);
  assert.ok(paintedPart(page((x, y) => (y < 280 ? [120, 190, 240] : [255, 255, 255]))) > 0.3);
});
