// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// figures made of the points of a stroke, see ink.js. a point that comes twice is a sharp corner
import { far, flatten, middle, PAGE, resample, simplify, toPoints, toText } from './ink.js';

const whole = (points) => points.map((point) => point.map((value) => Math.max(0, Math.round(value))));

export function boxOf(points) {
  const [xs, ys] = [0, 1].map((k) => points.map((point) => point[k]));
  const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

const corners = (points) => [points[0], ...points.slice(1).flatMap((point) => [point, point]), points[0]];

const ELLIPSE = 20;
// the smooth line goes through the middles between its points, so they stand a bit outside
function ellipse({ left, top, width, height }) {
  const out = 1 / Math.cos(Math.PI / ELLIPSE);
  const around = Array.from({ length: ELLIPSE }, (_, i) => {
    const angle = (i * 2 * Math.PI) / ELLIPSE;
    return [left + (width / 2) * (1 + out * Math.cos(angle)), top + (height / 2) * (1 + out * Math.sin(angle))];
  });
  const seam = middle(around.at(-1), around[0]);
  return [seam, ...around, seam];
}

function arrow(from, to) {
  const length = far(from, to);
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const wing = Math.min(420, Math.max(90, length * 0.28));
  const [one, other] = [-1, 1].map((side) => [to[0] - wing * Math.cos(angle + side * 0.45), to[1] - wing * Math.sin(angle + side * 0.45)]);
  return [from, to, to, one, one, to, to, other];
}

// a figure between the place where the finger came down and the place where it is now
export function shapeOf(name, from, to) {
  const box = boxOf([from, to]);
  const { left, top, right, bottom, width } = box;
  return whole({
    line: () => [from, to],
    arrow: () => arrow(from, to),
    frame: () => corners([[left, top], [right, top], [right, bottom], [left, bottom]]),
    ellipse: () => ellipse(box),
    triangle: () => corners([[left + width / 2, top], [right, bottom], [left, bottom]]),
  }[name]());
}

const STRAIGHT = 0.12; // how far a line may bend, a part of its length
const LEVEL = 0.09; // radians. almost level is level

function straight(from, to) {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const turn = Math.round(angle / (Math.PI / 2));
  if (Math.abs(angle - turn * (Math.PI / 2)) > LEVEL) return [from, to];
  const [x, y] = middle(from, to);
  return turn % 2 ? [[x, from[1]], [x, to[1]]] : [[from[0], y], [to[0], y]];
}

function area(points) {
  return Math.abs(points.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length];
    return sum + x * nextY - nextX * y;
  }, 0)) / 2;
}

// takes the shaking out of a line that is no figure
export function smooth(points) {
  let line = resample(points, 60);
  for (let times = 0; times < 3; times += 1) {
    line = line.map((point, i) => (i && i < line.length - 1 ? [0, 1].map((k) => (line[i - 1][k] + 2 * point[k] + line[i + 1][k]) / 4) : point));
  }
  return whole(simplify(line, 4));
}

function closed(points, box) {
  const size = Math.hypot(box.width, box.height);
  // the round first: four corners can be found in a circle too
  const wrong = points.map(([x, y]) => Math.abs(Math.hypot((x - box.left - box.width / 2) / (box.width / 2), (y - box.top - box.height / 2) / (box.height / 2)) - 1));
  if (wrong.reduce((sum, one) => sum + one, 0) / wrong.length < 0.1) {
    if (Math.abs(box.width - box.height) > 0.15 * Math.max(box.width, box.height)) return ellipse(box);
    const side = (box.width + box.height) / 2; // almost a circle
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    return ellipse({ left: x - side / 2, top: y - side / 2, width: side, height: side });
  }
  // the line begins anywhere on a side, so it is turned until it begins in its farthest corner
  const center = [box.left + box.width / 2, box.top + box.height / 2];
  const first = points.reduce((best, point, i) => (far(point, center) > far(points[best], center) ? i : best), 0);
  const around = [...points.slice(first), ...points.slice(0, first), points[first]];
  const found = simplify(around, size * 0.09).slice(0, -1);
  if (found.length === 3) return corners(found);
  if (found.length !== 4) return null;
  if (area(points) > 0.8 * box.width * box.height) return corners([[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]]);
  return corners(found);
}

// what the hand wanted to draw: a straight line, a circle, a frame, a triangle. else the same line without shaking
export function neat(points) {
  const box = boxOf(points);
  const size = Math.hypot(box.width, box.height);
  if (points.length < 3 || size < 60) return points;
  const line = resample(points, Math.max(20, size / 60));
  const [from, to] = [line[0], line.at(-1)];
  const chord = far(from, to);
  if (chord > 0.8 * size && simplify(line, chord * STRAIGHT).length === 2) return whole(straight(from, to));
  if (chord < 0.3 * size) {
    const figure = closed(line, box);
    if (figure) return whole(figure);
  }
  return smooth(points);
}

// points whose smooth line does not leave the given one: where it would cut a corner, the point comes twice
function hold(line) {
  const points = simplify(line, 1.5);
  return points.flatMap((point, i) => {
    if (!i || i === points.length - 1) return [point];
    const away = [0, 1].map((k) => (2 * point[k] - points[i - 1][k] - points[i + 1][k]) / 8);
    return Math.hypot(...away) > 3 ? [point, point] : [point];
  });
}

// the rubber takes only what it goes over. null = it did not touch the line, else what is left of it, maybe nothing
export function cutOut(stroke, way, size) {
  const points = toPoints(stroke.points);
  const reach = size + stroke.width / 2;
  const box = boxOf(points);
  const near = way.filter(([x, y]) => x > box.left - reach && x < box.right + reach && y > box.top - reach && y < box.bottom + reach);
  if (!near.length) return null;
  const pieces = [[]];
  let touched = false;
  for (const point of flatten(points)) {
    if (near.some((at) => far(at, point) <= reach)) {
      touched = true;
      if (pieces.at(-1).length) pieces.push([]);
    } else pieces.at(-1).push(point);
  }
  if (!touched) return null;
  return pieces.filter((piece) => piece.length > 1).map((piece) => ({ ...stroke, points: toText(whole(hold(piece))) }));
}

// ---- what is chosen ----

export function boxAround(strokes) {
  const boxes = strokes.map((stroke) => {
    const box = boxOf(toPoints(stroke.points));
    const half = stroke.width / 2;
    return [[box.left - half, box.top - half], [box.right + half, box.bottom + half]];
  });
  return boxOf(boxes.flat());
}

function isInside([x, y], loop) {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i, i += 1) {
    const [[ax, ay], [bx, by]] = [loop[i], loop[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

// a hand is not exact, so most of a line inside the loop is enough
export function isLooped(stroke, loop) {
  const line = flatten(toPoints(stroke.points), 80);
  return line.filter((point) => isInside(point, loop)).length > line.length * 0.6;
}

// how the points move: a move, a bigger size from a corner that stays, a turn around the middle
export const moveBy = ([dx, dy]) => ([x, y]) => [x + dx, y + dy];
export const growFrom = ([cx, cy], times) => ([x, y]) => [cx + (x - cx) * times, cy + (y - cy) * times];
export const turnAround = ([cx, cy], angle) => ([x, y]) => [
  cx + (x - cx) * Math.cos(angle) - (y - cy) * Math.sin(angle),
  cy + (x - cx) * Math.sin(angle) + (y - cy) * Math.cos(angle),
];

// the whole thing stays on the page
export function keepOnPage([dx, dy], box, height) {
  const inside = (move, from, to, most) => Math.max(-from, Math.min(most - to, move));
  return [inside(dx, box.left, box.right, PAGE), inside(dy, box.top, box.bottom, height)];
}

// a line of a fountain pen has its own width in every point, it grows together with the rest
export const changed = (stroke, how, times = 1) => ({
  ...stroke,
  width: Math.min(1000, Math.max(1, Math.round(stroke.width * times))),
  points: toText(whole(toPoints(stroke.points).map((point) => [...how(point), ...point.slice(2).map((width) => width * times)]))),
});
