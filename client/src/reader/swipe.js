// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// was it a swipe that turns the page? the text pages (paginator.js) and the pages of a file (touch.js) ask here
export const SURE = 10; // px, after them it is known where the finger goes
const LEAST = 24; // px, a shorter move is an accident
const QUICK = 0.25; // px in a millisecond
const FAR = 0.24; // part of the screen, a slow move this long turns the page too
const LATELY = 90; // ms, the speed is counted of the last moves, one move alone says too little

// moves = [{ at: place, t: time }]
export function speedOf(moves, now = moves.at(-1)?.t) {
  const from = moves.findIndex(({ t }) => now - t <= LATELY);
  if (from < 0) return 0; // the finger has rested
  const end = moves.at(-1);
  const first = moves[Math.max(0, Math.min(from, moves.length - 2))]; // a slow phone tells about few moves
  return end.t > first.t ? (end.at - first.at) / (end.t - first.t) : 0;
}

// moved = px from the start, speed = px in a millisecond at the end. gives -1, 0 or 1, the sign is of the move
export function swiped(moved, speed, width) {
  const way = Math.sign(moved);
  if (Math.abs(moved) < LEAST) return 0;
  if (speed * way < -QUICK / 2) return 0; // the finger went back: the reader has changed their mind
  return speed * way > QUICK || Math.abs(moved) > width * FAR ? way : 0;
}
