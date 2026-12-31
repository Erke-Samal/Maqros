// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { flatten, inkPath, simplify, toPoints, toText } from '../src/reader/ink.js';
import { boxOf, changed, cutOut, growFrom, isLooped, keepOnPage, moveBy, neat, shapeOf, turnAround } from '../src/reader/shapes.js';

// a hand that shakes a bit, the same one every time
const shaky = (points, by = 25) => points.map(([x, y], i) => [x + by * Math.sin(i * 1.7), y + by * Math.cos(i * 2.3)]);
const between = (corners, many = 25) => corners.slice(1).flatMap((to, i) => Array.from({ length: many }, (_, j) => [0, 1].map((k) => corners[i][k] + ((to[k] - corners[i][k]) * j) / many)));
const near = (one, other, most) => Math.abs(one - other) <= most;
const around = (rx, ry, from = 0) => Array.from({ length: 60 }, (_, i) => [3000 + rx * Math.cos(from + i / 9.7), 3000 + ry * Math.sin(from + i / 9.7)]);

test('a crooked line becomes a straight one, and almost level is level', () => {
  const line = neat(shaky(between([[1000, 2000], [2000, 2120], [3000, 2030]])));
  assert.equal(line.length, 2);
  assert.equal(line[0][1], line[1][1]);
  const across = neat(shaky(between([[1000, 1000], [3000, 2500]])));
  assert.equal(across.length, 2);
  assert.ok(across[1][1] - across[0][1] > 1300);
});

test('a circle, a frame and a triangle are known, wherever they begin', () => {
  for (const from of [0, 1, 2.5]) {
    const box = boxOf(flatten(neat(shaky(around(800, 830, from)))));
    assert.ok(near(box.width, box.height, 6), JSON.stringify(box));
  }
  const oval = boxOf(flatten(neat(shaky(around(1200, 600)))));
  assert.ok(near(oval.width, 2400, 80) && near(oval.height, 1200, 80), JSON.stringify(oval));
  for (const start of [[1000, 1000], [1700, 1000]]) {
    const frame = neat(shaky(between([start, [3000, 1000], [3000, 2000], [1000, 2000], [1000, 1000], start])));
    assert.equal(new Set(frame.map(String)).size, 4, 'four corners');
    assert.equal(new Set(frame.map(([x]) => x)).size, 2, 'its sides are upright');
  }
  const triangle = neat(shaky(between([[2000, 1000], [3000, 2500], [1000, 2500], [2000, 1000]])));
  assert.equal(new Set(triangle.map(String)).size, 3);
});

test('a word written by hand stays a word', () => {
  const wave = Array.from({ length: 80 }, (_, i) => [1000 + i * 30, 2000 + 300 * Math.sin(i / 4)]);
  const box = boxOf(neat(wave));
  assert.ok(box.height > 450, JSON.stringify(box));
});

test('a drawn figure fills the space between two places', () => {
  for (const name of ['line', 'arrow', 'frame', 'ellipse', 'triangle']) {
    const box = boxOf(flatten(shapeOf(name, [3000, 3000], [1000, 2000])));
    assert.ok(near(box.left, 1000, 12) && near(box.right, 3000, 12) && box.top < 2012 && near(box.bottom, 3000, 12), `${name} ${JSON.stringify(box)}`);
    for (const point of shapeOf(name, [0, 0], [40, 10])) assert.ok(point.every((value) => value >= 0 && Number.isInteger(value)), name);
  }
});

test('the rubber cuts a line in two and leaves the rest where it was', () => {
  const line = { id: 'a', color: 'red', width: 20, points: '1000 1000 3000 1000' };
  const [left, right] = cutOut(line, [[2000, 1010]], 60);
  assert.equal(left.color, 'red');
  assert.ok(near(boxOf(toPoints(left.points)).right, 1930, 30) && near(boxOf(toPoints(right.points)).left, 2070, 30));
  assert.equal(cutOut(line, [[2000, 1200]], 60), null);
  assert.deepEqual(cutOut({ ...line, points: '1000 1000' }, [[1000, 1000]], 60), []);

  // a frame without one corner still has the other ones sharp
  const frame = { ...line, points: toText(shapeOf('frame', [1000, 1000], [3000, 2000])) };
  const [first, second] = cutOut(frame, [[3000, 1000]], 60);
  const rest = [first, second].flatMap((piece) => flatten(toPoints(piece.points)));
  for (const corner of [[1000, 1000], [3000, 2000], [1000, 2000]]) assert.ok(rest.some(([x, y]) => Math.hypot(x - corner[0], y - corner[1]) < 3), String(corner));
  for (const [x, y] of rest) assert.ok([x - 1000, x - 3000, y - 1000, y - 2000].some((away) => Math.abs(away) < 4), `${x} ${y}`);
});

test('a round line keeps its form under the rubber, also many times', () => {
  let left = [{ id: 'a', color: 'red', width: 20, points: toText(shapeOf('ellipse', [1000, 1000], [3000, 3000])) }];
  for (const angle of [0, 1, 2, 3, 4, 5]) left = left.flatMap((one) => cutOut(one, [[2000 + 1000 * Math.cos(angle), 2000 + 1000 * Math.sin(angle)]], 60) ?? [one]);
  assert.ok(left.length >= 6);
  for (const point of left.flatMap((one) => flatten(toPoints(one.points)))) assert.ok(near(Math.hypot(point[0] - 2000, point[1] - 2000), 1000, 14), String(point));
});

test('what is chosen moves, grows and turns', () => {
  const line = { width: 20, points: '1000 1000 3000 1000' };
  assert.equal(changed(line, moveBy([100, 50])).points, '1100 1050 3100 1050');
  assert.equal(changed(line, growFrom([1000, 1000], 0.5)).points, '1000 1000 2000 1000');
  assert.equal(changed(line, turnAround([2000, 1000], Math.PI / 2)).points, '2000 0 2000 2000');
  assert.deepEqual(keepOnPage([-2000, 90], { left: 500, right: 900, top: 10, bottom: 100 }, 14000), [-500, 90]);
  const loop = [[500, 500], [3500, 500], [3500, 1500], [500, 1500]];
  assert.ok(isLooped(line, loop));
  assert.ok(!isLooped({ ...line, points: '1000 3000 3000 3000' }, loop));
});

test('a line of a fountain pen keeps its width in every point', () => {
  const points = [[1000, 1000, 20], [2000, 1000, 60], [3000, 1000, 20]];
  assert.deepEqual(toPoints(toText(points)), points);
  assert.equal(simplify(points).length, 3, 'only the width changes, and it stays');
  assert.match(inkPath(points), /^M[\d.L\s-]+z/);
  const line = { id: 'a', color: 'red', width: 40, points: toText(points) };
  assert.equal(changed(line, growFrom([1000, 1000], 2), 2).points, toText([[1000, 1000, 40], [3000, 1000, 120], [5000, 1000, 40]]));
  const [left] = cutOut(line, [[2000, 1000]], 100);
  assert.ok(toPoints(left.points).every(([, , width]) => width >= 20 && width <= 60));
});
