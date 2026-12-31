// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the frame of a piece that is cut out. a box = { left, top, right, bottom }, a point = [x, y], in pixels of the window
export const SMALLEST = 24;

const between = (low, value, high) => Math.max(low, Math.min(high, value));

export const boxOf = ([ax, ay], [bx, by]) => ({ left: Math.min(ax, bx), top: Math.min(ay, by), right: Math.max(ax, bx), bottom: Math.max(ay, by) });

// what a press takes hold of: a side or a corner ('n', 'se' …), 'move' inside of it, null = it is outside
export function gripAt(box, [x, y], near) {
  if (x < box.left - near || x > box.right + near || y < box.top - near || y > box.bottom + near) return null;
  // in a small frame there must be a place to move it, so the sides are thinner there
  const [inX, inY] = [Math.min(near, (box.right - box.left) / 4), Math.min(near, (box.bottom - box.top) / 4)];
  const side = (y < box.top + inY ? 'n' : y > box.bottom - inY ? 's' : '') + (x < box.left + inX ? 'w' : x > box.right - inX ? 'e' : '');
  return side || 'move';
}

// the frame after its grip was moved, it stays inside of the limits
export function moved(box, grip, [dx, dy], limits) {
  if (grip === 'move') {
    const x = between(Math.min(0, limits.left - box.left), dx, Math.max(0, limits.right - box.right));
    const y = between(Math.min(0, limits.top - box.top), dy, Math.max(0, limits.bottom - box.bottom));
    return { left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y };
  }
  const next = { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
  if (grip.includes('w')) next.left = Math.min(Math.max(limits.left, box.left + dx), box.right - SMALLEST);
  if (grip.includes('e')) next.right = Math.max(Math.min(limits.right, box.right + dx), box.left + SMALLEST);
  if (grip.includes('n')) next.top = Math.min(Math.max(limits.top, box.top + dy), box.bottom - SMALLEST);
  if (grip.includes('s')) next.bottom = Math.max(Math.min(limits.bottom, box.bottom + dy), box.top + SMALLEST);
  return next;
}

// a press on a page gives a frame around it, it is corrected after that
export function around([x, y], page) {
  const [width, height] = [(page.right - page.left) * 0.7, (page.bottom - page.top) * 0.25];
  const left = between(page.left, x - width / 2, page.right - width);
  const top = between(page.top, y - height / 2, page.bottom - height);
  return { left, top, right: left + width, bottom: top + height };
}
