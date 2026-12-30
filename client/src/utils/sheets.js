// SPDX-License-Identifier: AGPL-3.0-or-later
// on a phone menus and windows are sheets at the bottom. a sheet follows the finger down and goes away
export const SHEETS = '(max-width: 600px) and (orientation: portrait)';
const SHEET = '.popover, .dialog:not(.jump), .sidebar';
const NOT_A_HANDLE = 'input:not([type="checkbox"], [type="radio"]), textarea, select, canvas, [contenteditable]';
const FAR = 90; // px
const FAST = 0.5; // px in a millisecond
const START = 8; // px, before it a finger only presses

export const isSheet = (element) => element.matches(SHEET) && matchMedia(SHEETS).matches;

// moved = px down, time = ms since the last move
export const goesAway = (moved, speed) => moved > FAR || (moved > START && speed > FAST);

// a list inside the sheet that is not at its top scrolls first
function isScrolled(element, sheet) {
  for (let one = element; one; one = one.parentElement) {
    if (one.scrollTop > 0) return true;
    if (one === sheet) return false;
  }
  return false;
}

let users = 0;
let close;
let drag = null; // { sheet, x, y, moved, at, speed, on }

function start(e) {
  const sheet = e.target.closest?.(SHEET);
  const free = e.touches.length === 1 && sheet && isSheet(sheet) && !e.target.closest(NOT_A_HANDLE) && !isScrolled(e.target, sheet);
  if (drag?.on) rest();
  drag = free ? { sheet, x: e.touches[0].clientX, y: e.touches[0].clientY, moved: 0, at: e.timeStamp, speed: 0, on: false } : null;
}

function move(e) {
  if (!drag) return;
  const { clientX, clientY } = e.touches[0];
  const down = clientY - drag.y;
  if (!drag.on) {
    if (Math.hypot(clientX - drag.x, down) < START) return;
    if (down < Math.abs(clientX - drag.x) * 1.5 || !e.cancelable) { // up or to a side: it is a scroll
      drag = null;
      return;
    }
    drag.on = true;
    drag.y = clientY; // it does not jump by the first pixels
    drag.sheet.style.transition = 'none';
    drag.sheet.style.animation = 'none';
  }
  e.preventDefault();
  const moved = Math.max(0, clientY - drag.y);
  const time = e.timeStamp - drag.at;
  if (time > 0) drag.speed = (moved - drag.moved) / time;
  Object.assign(drag, { moved, at: e.timeStamp });
  drag.sheet.style.translate = `0 ${moved}px`;
}

// back to its place
function rest() {
  const { sheet } = drag;
  drag = null;
  sheet.style.transition = 'translate 0.25s cubic-bezier(0.32, 0.72, 0, 1)';
  sheet.style.translate = '0 0';
  setTimeout(() => {
    if (drag?.sheet !== sheet) for (const name of ['transition', 'translate']) sheet.style.removeProperty(name);
  }, 260);
}

function end(e) {
  if (!drag?.on) {
    drag = null;
    return;
  }
  const { sheet, moved, speed, at } = drag;
  const isHeld = e.timeStamp - at > 80; // it stood still before the finger went up
  if (e.type === 'touchcancel' || !goesAway(moved, isHeld ? 0 : speed)) return rest();
  drag = null;
  sheet.style.removeProperty('transition');
  close(); // a sheet that React removes slides on from here, see fadeOut. one that stays in the page is moved by the css
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const name of ['translate', 'animation']) sheet.style.removeProperty(name);
  }));
}

// the page may not scroll while a sheet moves, so these listeners are slow for scrolling. they are here only while something is open
export function listenToSheets(onClose) {
  close = onClose;
  users += 1;
  if (users === 1) {
    document.addEventListener('touchstart', start, { passive: false });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
  }
  return () => {
    users -= 1;
    if (users) return;
    document.removeEventListener('touchstart', start);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    document.removeEventListener('touchcancel', end);
  };
}
