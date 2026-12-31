// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { edgeOf, mirrorOf, paintRim, RIM, shiftOf } from '../src/utils/lens.js';

const image = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
const light = (color) => { const one = image(4, 4); for (let i = 0; i < 64; i += 1) one.data[i] = i % 4 === 3 ? 255 : color(i); return one; };
const at = ({ width, data }, x, y) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
const view = { width: 400, height: 800 };

test('the edge bends light, the middle does not', () => {
  assert.ok(shiftOf(0.02) > shiftOf(0.3) && shiftOf(0.3) > shiftOf(0.8));
  assert.ok(shiftOf(1) < 0.01);
  assert.ok(mirrorOf(0.01) > 0.2 && mirrorOf(1) < 0.05);
});

test('the edge is found on a straight side and in a round corner', () => {
  assert.deepEqual(edgeOf(100, 3, 200, 100, 20), { deep: 3, nx: 0, ny: -1 });
  const corner = edgeOf(20 - 20 * Math.SQRT1_2, 20 - 20 * Math.SQRT1_2, 200, 100, 20);
  assert.ok(Math.abs(corner.deep) < 1e-9 && Math.abs(corner.nx - corner.ny) < 1e-9 && corner.nx < 0);
});

test('only a ring is painted, the corners are cut off', () => {
  const rim = paintRim(image(200, 120), { left: 0, top: 0, width: 200, height: 120, r: 20 }, view, light(() => 90));
  assert.equal(at(rim, 100, 60)[3], 0);
  assert.equal(at(rim, 0, 0)[3], 0);
  assert.ok(at(rim, 100, 0)[3] > 100);
  assert.equal(at(rim, 100, RIM + 2)[3], 0);
});

test('every place has its own light', () => {
  const box = { width: 200, height: 120, r: 20 };
  const sides = light((i) => (i % 16 < 8 ? 40 : 200)); // dark on the left, bright on the right
  const [left, right] = [0, 200].map((x) => paintRim(image(200, 120), { ...box, left: x, top: 300 }, view, sides));
  assert.ok(at(right, 100, 8)[1] > at(left, 100, 8)[1]);
  // the side that looks at the lamp is brighter than the lower one
  assert.ok(at(left, 100, 1)[3] > at(left, 100, 118)[3] || at(left, 100, 1)[0] > at(left, 100, 118)[0]);
});
