// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// on a phone menus and windows are sheets at the bottom. a sheet follows the finger down and goes away
export const SHEETS = '(max-width: 600px)';
const SHEET = '.popover, .dialog:not(.jump), .sidebar';
const NOT_A_HANDLE = 'input:not([type="checkbox"], [type="radio"]), textarea, select, canvas, [contenteditable]';
const FAR = 90; // px
const FAST = 0.35; // px in a millisecond
const START = 8; // px, before it a finger only presses
const GRAB = 40; // px, the upper edge with the handle: it moves the sheet even when its list is not at the top
const LAST = 100; // ms, the speed of a finger is measured over them

export const isSheet = (element) => element.matches(SHEET) && matchMedia(SHEETS).matches;

// moved = px down, speed = px in a millisecond, height = of the sheet: a low one goes away sooner
export const goesAway = (moved, speed, height = Infinity) => moved > Math.min(FAR, height * 0.3) || (moved > START && speed > FAST);
// ms, the sheet goes on as fast as the finger threw it
export const timeAway = (rest, speed) => Math.round(Math.min(260, Math.max(120, (rest / Math.max(speed, 0.1)) * 1.6)));

// px in a millisecond. points = [{ y, at }], one shaking move at the end must not decide
export function speedOf(points, now) {
  const last = points.filter(({ at }) => now - at <= LAST);
  if (last.length < 2) return 0;
  const [first, end] = [last[0], last.at(-1)];
  return (end.y - first.y) / Math.max(1, end.at - first.at);
}

// a list inside the sheet that is not at its top scrolls first
function isScrolled(element, sheet) {
  for (let one = element; one; one = one.parentElement) {
    if (one.scrollTop > 0) return true;
    if (one === sheet) return false;
  }
  return false;
}

// does anything between the finger and the sheet scroll? if not, the page behind would do it
function canScroll(element, sheet) {
  for (let one = element; one; one = one.parentElement) {
    if ((one.scrollHeight > one.clientHeight + 1 || one.scrollWidth > one.clientWidth + 1) && /auto|scroll/.test(getComputedStyle(one).overflow)) return true;
    if (one === sheet) return false;
  }
  return false;
}

// a panel or a picture on the whole screen is also closed by Back, but it is not a sheet
const isAnyOpen = () => matchMedia(SHEETS).matches && [...document.querySelectorAll(SHEET)].some((one) => one.checkVisibility({ visibilityProperty: true }));

let users = 0;
let close;
let held = false; // the finger is on nothing that scrolls
let drag = null; // { sheet, height, x, y, moved, points, on }

// the dark behind the sheet goes away with it
function shade(sheet, share) {
  const behind = sheet.matches('.sidebar') ? document.querySelector('.backdrop') : sheet.matches('dialog') ? sheet : null;
  if (share === null) behind?.style.removeProperty('--shade');
  else behind?.style.setProperty('--shade', share);
}

function start(e) {
  const touched = e.target instanceof Element ? e.target : null;
  const sheet = touched?.closest(SHEET);
  const inside = sheet && isSheet(sheet);
  held = inside ? !touched.closest(NOT_A_HANDLE) && !canScroll(touched, sheet) : isAnyOpen();
  const { clientX: x, clientY: y } = e.touches[0];
  const box = inside && sheet.getBoundingClientRect();
  const free = e.touches.length === 1 && inside && !touched.closest(NOT_A_HANDLE) && (y - box.top < GRAB || !isScrolled(touched, sheet));
  if (drag?.on) rest();
  drag = free ? { sheet, height: box.height, x, y, moved: 0, points: [], on: false } : null;
}

function move(e) {
  if (held && e.cancelable) e.preventDefault();
  if (!drag) return;
  const { clientX, clientY } = e.touches[0];
  const down = clientY - drag.y;
  if (!drag.on) {
    if (Math.hypot(clientX - drag.x, down) < START) return;
    if (down < Math.abs(clientX - drag.x) || !e.cancelable) { // up or to a side: it is a scroll
      drag = null;
      return;
    }
    drag.on = true;
    drag.y = clientY; // it does not jump by the first pixels
    drag.sheet.style.transition = 'none';
    drag.sheet.style.animation = 'none';
  }
  e.preventDefault();
  drag.moved = Math.max(0, clientY - drag.y);
  drag.points.push({ y: clientY, at: e.timeStamp });
  if (drag.points.length > 20) drag.points.shift();
  drag.sheet.style.translate = `0 ${drag.moved}px`;
  shade(drag.sheet, 1 - drag.moved / drag.height);
}

// back to its place
function rest() {
  const { sheet } = drag;
  drag = null;
  sheet.style.transition = 'translate 0.25s cubic-bezier(0.32, 0.72, 0, 1)';
  sheet.style.translate = '0 0';
  shade(sheet, null);
  setTimeout(() => {
    if (drag?.sheet !== sheet) for (const name of ['transition', 'translate']) sheet.style.removeProperty(name);
  }, 260);
}

function end(e) {
  held = false;
  if (!drag?.on) {
    drag = null;
    return;
  }
  const { sheet, moved, height, points } = drag;
  const speed = speedOf(points, e.timeStamp); // 0 when it stood still before the finger went up
  if (e.type === 'touchcancel' || !goesAway(moved, speed, height)) return rest();
  drag = null;
  // it goes on from the finger with the same speed, and only then the window is closed
  const time = timeAway(height - moved, speed);
  const onClose = close;
  sheet.style.pointerEvents = 'none';
  sheet.style.transition = `translate ${time}ms cubic-bezier(0.25, 0.6, 0.45, 1)`;
  sheet.style.translate = '0 100%';
  shade(sheet, 0);
  setTimeout(() => {
    onClose();
    // it stays in the page, or a question keeps it open: then it comes back by the css
    requestAnimationFrame(() => requestAnimationFrame(() => {
      for (const name of ['translate', 'animation', 'transition', 'pointer-events']) sheet.style.removeProperty(name);
      shade(sheet, null);
    }));
  }, time);
}

// the page may not scroll while a sheet moves, so these listeners are slow for scrolling. they are here only while something is open
export function listenToSheets(onClose) {
  close = onClose;
  users += 1;
  if (users === 1) {
    document.documentElement.classList.add('held'); // the page behind stops and stays, see index.css
    document.addEventListener('touchstart', start, { passive: false });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
  }
  return () => {
    users -= 1;
    if (users) return;
    held = false;
    document.documentElement.classList.remove('held');
    document.removeEventListener('touchstart', start);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    document.removeEventListener('touchcancel', end);
  };
}
