// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { isTouched, pathOf, simplify, toPoints, toText } from '../src/reader/ink.js';

test('points become a text and come back', () => {
  const points = [[0, 5], [10, 20], [10000, 14000]];
  assert.equal(toText(points), '0 5 10 20 10000 14000');
  assert.deepEqual(toPoints(toText(points)), points);
  assert.deepEqual(toPoints(''), []);
  assert.deepEqual(toPoints('1 2 x 4 5'), [[1, 2]]);
});

test('a straight line needs two points, a corner stays', () => {
  const line = Array.from({ length: 500 }, (_, i) => [i * 10, i * 10 + (i % 2)]);
  assert.deepEqual(simplify(line), [line[0], line.at(-1)]);
  assert.deepEqual(simplify([[0, 0], [500, 1], [1000, 0], [1000, 500], [1000, 1000]]), [[0, 0], [1000, 0], [1000, 1000]]);
  const circle = Array.from({ length: 1000 }, (_, i) => [Math.round(5000 + 1000 * Math.cos(i / 159)), Math.round(5000 + 1000 * Math.sin(i / 159))]);
  const less = simplify(circle);
  assert.ok(less.length > 15 && less.length < 80, `${less.length} points`);
});

test('the path of a dot, a line and a curve', () => {
  assert.equal(pathOf([]), '');
  assert.equal(pathOf([[1, 2]]), 'M1 2h1');
  assert.equal(pathOf([[1, 2], [3, 4]]), 'M1 2L3 4');
  assert.equal(pathOf([[0, 0], [10, 0], [10, 10]]), 'M0 0Q10 0 10 5L10 10');
});

test('the rubber finds a line between its points', () => {
  const stroke = { points: '0 0 1000 0', width: 30 };
  assert.ok(isTouched(stroke, [500, 60], 60));
  assert.ok(!isTouched(stroke, [500, 200], 60));
  assert.ok(!isTouched(stroke, [1200, 0], 60));
  assert.ok(isTouched({ points: '5 5', width: 30 }, [20, 5], 60));
});
