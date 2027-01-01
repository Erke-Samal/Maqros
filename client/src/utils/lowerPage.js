// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the page of a recording lies over the library like a big sheet. it goes down by "Back", by the button of the phone and by a
// finger. a copy of it moves, and the library is drawn under the copy meanwhile, so nobody waits and sees an empty screen
import { isStill } from './moves.js';
import { goesAway, speedOf, timeAway } from './sheets.js';

const TIME = 340;
const BACK = 260;
const START = 10; // px, before it a finger only presses
const NOT_A_HANDLE = 'input, select, textarea';

let now = null; // { page, layer, moved, speed, leaves }

function lift(page) {
  const layer = Object.assign(document.createElement('div'), { className: 'lowering', inert: true });
  layer.setAttribute('aria-hidden', 'true');
  const copy = page.cloneNode(true);
  copy.style.marginTop = `${page.getBoundingClientRect().top}px`; // it may be scrolled
  layer.append(copy);
  document.body.append(layer);
  page.style.visibility = 'hidden';
  now = { page, layer, moved: 0, speed: 0, leaves: false };
  return now;
}

function put(one) {
  one.layer.remove();
  one.page.style.visibility = '';
  if (now === one) now = null;
}

const slide = (one, to, duration, easing) => one.layer.animate([{ translate: `0 ${one.moved}px` }, { translate: to }], { duration, easing, fill: 'forwards' }).finished.catch(() => {}).then(() => put(one));

// go = change the page. without it the page is being changed already
export function lowerPage(page, go) {
  if (now?.leaves) return;
  if (!page || isStill()) {
    if (now) put(now);
    return go?.();
  }
  const one = now ?? lift(page);
  one.leaves = true;
  const time = one.moved ? Math.max(180, timeAway(innerHeight - one.moved, one.speed)) : TIME;
  slide(one, '0 100%', time, one.moved ? 'cubic-bezier(0.25, 0.6, 0.45, 1)' : 'cubic-bezier(0.4, 0, 0.3, 1)');
  // the first picture of the motion goes out before the library is counted, then the graphics card moves it alone
  if (go) requestAnimationFrame(() => setTimeout(go));
}

// a finger that goes down takes the page with it. leave = the same as "Back"
export function pullDown(page, leave) {
  let drag = null; // { x, y, on, points }
  function start(e) {
    const { clientX: x, clientY: y } = e.touches[0];
    if (drag?.on) rest();
    const free = e.touches.length === 1 && !now && scrollY <= 0 && !e.target.closest?.(NOT_A_HANDLE) && !document.querySelector('dialog[open]');
    drag = free ? { x, y, on: false, points: [] } : null;
  }
  function move(e) {
    if (!drag) return;
    const { clientX, clientY } = e.touches[0];
    const down = clientY - drag.y;
    if (!drag.on) {
      if (Math.hypot(clientX - drag.x, down) < START) return;
      if (down < Math.abs(clientX - drag.x) || !e.cancelable) {
        drag = null;
        return;
      }
      Object.assign(drag, { on: true, y: clientY });
      if (!isStill()) lift(page);
    }
    e.preventDefault();
    drag.moved = Math.max(0, clientY - drag.y);
    drag.points = [...drag.points.slice(-20), { y: clientY, at: e.timeStamp }];
    if (!now) return;
    now.moved = drag.moved;
    now.layer.style.translate = `0 ${now.moved}px`;
  }
  function rest() {
    drag = null;
    if (now && !now.leaves) slide(now, '0 0', BACK, 'cubic-bezier(0.32, 0.72, 0, 1)');
  }
  function end(e) {
    if (!drag?.on) {
      drag = null;
      return;
    }
    const { points, moved } = drag;
    const speed = speedOf(points, e.timeStamp);
    if (e.type === 'touchcancel' || !goesAway(moved ?? 0, speed)) return rest();
    drag = null;
    if (now) now.speed = speed;
    leave();
  }
  page.addEventListener('touchstart', start, { passive: true });
  page.addEventListener('touchmove', move, { passive: false });
  page.addEventListener('touchend', end);
  page.addEventListener('touchcancel', end);
  return () => {
    page.removeEventListener('touchstart', start);
    page.removeEventListener('touchmove', move);
    page.removeEventListener('touchend', end);
    page.removeEventListener('touchcancel', end);
    if (now?.page === page && !now.leaves) put(now);
  };
}
