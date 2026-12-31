// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// lines of a pen on a page of a pdf, djvu or comic. a stroke = { id, page, color, width, points: 'x y x y' },
// 10000 is the width of the page, so a line stays on its place with every zoom
export const PAGE = 10000;

// the same names are in core/src/ink.rs
export const PENS = {
  black: '#1f2328', white: '#ffffff', red: '#d03238', orange: '#e8730c', green: '#1f8a4c', blue: '#2563d9', purple: '#8a3fd1',
  marker: '#ffd500', 'marker-orange': '#ff9a3d', 'marker-pink': '#ff6fae', 'marker-green': '#5fd35f', 'marker-blue': '#4db8ff', 'marker-purple': '#b388ff',
};
export const isMarker = (color) => color.startsWith('marker');
// a name, or an own color: #1e90ff, for a marker marker#1e90ff
export const hexOf = (color) => PENS[color] ?? color.match(/^(?:marker)?(#[\da-f]{6})$/i)?.[1] ?? PENS.black;
export const WIDTHS = ['thin', 'middle', 'thick'];
export const widthOf = (color, size = 'middle') => (isMarker(color) ? [130, 220, 360] : [16, 28, 60])[WIDTHS.indexOf(size)];

const SVG = 'http://www.w3.org/2000/svg';

// a fountain pen has a third number in a point, the width of the line there. it is kept in front of x
const PACK = 100000;
export const toText = (points) => points.map(([x, y, width = 0]) => `${x + width * PACK} ${y}`).join(' ');

export function toPoints(text) {
  const numbers = text.split(' ').map(Number);
  const points = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) if (Number.isFinite(numbers[i]) && Number.isFinite(numbers[i + 1])) {
    const width = Math.floor(numbers[i] / PACK);
    points.push(width > 0 ? [numbers[i] % PACK, numbers[i + 1], width] : [numbers[i], numbers[i + 1]]);
  }
  return points;
}

export const far = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);
export const middle = (from, to) => from.map((value, k) => (value + to[k]) / 2);

// how far a point is from the line between a and b
function away([x, y], [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const part = length ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - part * dx, y - ay - part * dy);
}

// a pen gives hundreds of points in a second. leaves only those that change the shape (Douglas-Peucker, without recursion)
export function simplify(points, most = 5) {
  if (points.length < 3) return points;
  const keep = new Set([0, points.length - 1]);
  const parts = [[0, points.length - 1]];
  while (parts.length) {
    const [from, to] = parts.pop();
    let far = most;
    let at = 0;
    for (let i = from + 1; i < to; i++) {
      const change = points[i][2] ? Math.abs(points[i][2] - (points[from][2] + points[to][2]) / 2) / 2 : 0;
      const distance = Math.max(change, away(points[i], points[from], points[to]));
      if (distance > far) [far, at] = [distance, i];
    }
    if (!at) continue;
    keep.add(at);
    parts.push([from, at], [at, to]);
  }
  return points.filter((_, i) => keep.has(i));
}

// a smooth line: the points pull it, and it goes through the middle between them
export function pathOf(points) {
  if (!points.length) return '';
  const [first, ...rest] = points;
  if (!rest.length) return `M${first.join(' ')}h1`; // a dot
  const last = rest.pop();
  const curves = rest.map((point, i) => {
    const next = rest[i + 1] ?? last;
    return `Q${point.join(' ')} ${(point[0] + next[0]) / 2} ${(point[1] + next[1]) / 2}`;
  });
  return `M${first.join(' ')}${curves.join('')}L${last.join(' ')}`;
}

// the drawn line as many short steps
export function resample(points, step) {
  const line = [points[0]];
  for (const point of points.slice(1)) {
    const last = line.at(-1);
    const steps = Math.ceil(far(last, point) / step);
    for (let i = 1; i <= steps; i += 1) line.push(point.map((value, k) => last[k] + ((value - last[k]) * i) / steps));
  }
  return line;
}

// the same curve as pathOf draws, as a line of short steps
export function flatten(points, step = 25) {
  if (points.length < 3) return resample(points, step);
  const line = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const from = line.at(-1);
    const pull = points[i];
    const to = i < points.length - 2 ? middle(pull, points[i + 1]) : middle(pull, points.at(-1));
    const steps = Math.ceil((far(from, pull) + far(pull, to)) / step);
    for (let j = 1; j <= steps; j += 1) {
      const part = j / steps;
      line.push(from.map((value, k) => (1 - part) ** 2 * value + 2 * part * (1 - part) * pull[k] + part ** 2 * to[k]));
    }
  }
  line.push(...resample([line.at(-1), points.at(-1)], step).slice(1));
  return line;
}

// a line of a fountain pen is a figure: down along one side of the line and back along the other
export function inkPath(points) {
  const line = flatten(points, 40);
  const circle = ([x, y, width]) => `M${x - width / 2} ${y}a${width / 2} ${width / 2} 0 1 0 ${width} 0a${width / 2} ${width / 2} 0 1 0 ${-width} 0z`;
  if (line.length < 2) return circle(line[0]);
  const side = (way) => line.map(([x, y, width], i) => {
    const [from, to] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const length = far(from, to) || 1;
    return [x - (way * width * (to[1] - from[1])) / length / 2, y + (way * width * (to[0] - from[0])) / length / 2].map((value) => Math.round(value * 10) / 10).join(' ');
  });
  return `M${[...side(1), ...side(-1).reverse()].join('L')}z${circle(line[0])}${circle(line.at(-1))}`;
}

// the rubber touches the line
export function isTouched({ points, width }, at, size) {
  const line = toPoints(points);
  const reach = size + width / 2;
  return line.some((point, i) => away(at, line[Math.max(0, i - 1)], point) <= reach);
}

export function drawLine(doc, { color, width, points }) {
  const line = doc.createElementNS(SVG, 'path');
  if (points[0]?.[2]) {
    line.setAttribute('d', inkPath(points));
    line.setAttribute('fill', hexOf(color));
    return line;
  }
  line.setAttribute('d', pathOf(points));
  line.setAttribute('stroke', hexOf(color));
  line.setAttribute('stroke-width', width);
  if (isMarker(color)) line.setAttribute('stroke-opacity', '.4');
  return line;
}

export function inkLayer(doc) {
  const old = doc.querySelector('svg.maqros-ink');
  if (old) return old;
  const layer = doc.createElementNS(SVG, 'svg');
  layer.setAttribute('class', 'maqros-ink');
  // as wide as the page, and the height does not matter. a page of a pdf is drawn bigger for a sharp screen, see pdf.js
  layer.setAttribute('viewBox', `0 0 ${PAGE} 1`);
  layer.setAttribute('preserveAspectRatio', 'xMinYMin meet');
  layer.setAttribute('style', 'position: absolute; top: 0; left: 0; width: calc(100% * var(--sharp, 1)); height: calc(100% * var(--sharp, 1)); overflow: visible; pointer-events: none; z-index: 5; fill: none; stroke-linecap: round; stroke-linejoin: round;');
  (doc.body ?? doc.documentElement).append(layer);
  return layer;
}

const shown = new WeakMap(); // layer -> Map(id -> its line)
export const lineOf = (doc, id) => shown.get(doc.querySelector('svg.maqros-ink'))?.get(id);

// only what is new is drawn, a page can have a thousand lines
export function paintInk(doc, strokes) {
  if (!strokes.length && !doc.querySelector('svg.maqros-ink')) return;
  const layer = inkLayer(doc);
  const lines = shown.get(layer) ?? new Map();
  shown.set(layer, lines);
  const ids = new Set(strokes.map((stroke) => stroke.id));
  for (const [id, line] of lines) {
    if (ids.has(id)) continue;
    line.remove();
    lines.delete(id);
  }
  for (const stroke of strokes) {
    if (lines.has(stroke.id)) continue;
    const line = drawLine(doc, { ...stroke, points: toPoints(stroke.points) });
    layer.append(line);
    lines.set(stroke.id, line);
  }
}
