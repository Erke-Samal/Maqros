// SPDX-License-Identifier: AGPL-3.0-or-later
// lines of a pen on a page of a pdf, djvu or comic. a stroke = { id, page, color, width, points: 'x y x y' },
// 10000 is the width of the page, so a line stays on its place with every zoom
export const PAGE = 10000;

// the same names are in core/src/ink.rs
export const PENS = {
  black: '#1f2328', white: '#ffffff', red: '#d03238', orange: '#e8730c', green: '#1f8a4c', blue: '#2563d9', purple: '#8a3fd1',
  marker: '#ffd500', 'marker-orange': '#ff9a3d', 'marker-pink': '#ff6fae', 'marker-green': '#5fd35f', 'marker-blue': '#4db8ff', 'marker-purple': '#b388ff',
};
export const isMarker = (color) => color.startsWith('marker');
export const WIDTHS = ['thin', 'middle', 'thick'];
export const widthOf = (color, size = 'middle') => (isMarker(color) ? [130, 220, 360] : [16, 28, 60])[WIDTHS.indexOf(size)];

// a frame from one corner to the other. a point that comes twice is a sharp corner, see pathOf
export const frameOf = ([ax, ay], [bx, by]) => [[ax, ay], [bx, ay], [bx, ay], [bx, by], [bx, by], [ax, by], [ax, by], [ax, ay]];

const SVG = 'http://www.w3.org/2000/svg';

export const toText = (points) => points.map(([x, y]) => `${x} ${y}`).join(' ');

export function toPoints(text) {
  const numbers = text.split(' ').map(Number);
  const points = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) if (Number.isFinite(numbers[i]) && Number.isFinite(numbers[i + 1])) points.push([numbers[i], numbers[i + 1]]);
  return points;
}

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
      const distance = away(points[i], points[from], points[to]);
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

// the rubber touches the line
export function isTouched({ points, width }, at, size) {
  const line = toPoints(points);
  const reach = size + width / 2;
  return line.some((point, i) => away(at, line[Math.max(0, i - 1)], point) <= reach);
}

export function drawLine(doc, { color, width, points }) {
  const line = doc.createElementNS(SVG, 'path');
  line.setAttribute('d', pathOf(points));
  line.setAttribute('stroke', PENS[color] ?? PENS.black);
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
