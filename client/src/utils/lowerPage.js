// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a page with "Back" lies over the former one like a big sheet. it goes down by a finger, the player also by "Back" and by the
// button of the phone. a copy of it moves, under it lies the former page, and the real one is drawn meanwhile, so nobody waits
import { isStill } from './moves.js';
import { goesAway, speedOf, timeAway } from './sheets.js';
import { layUnder, quietRadios } from './under.js';

const TIME = 340;
const BACK = 260;
const START = 10; // px, before it a finger only presses
const NOT_A_HANDLE = 'input, select, textarea, canvas, [contenteditable], .popover';

let now = null; // { page, layer, under, moved, speed, leaves }

// the same frame around it, so the page looks as it did. the tabs and the side panel stay where they are
function copyOf(page) {
  const main = page.closest('main');
  const app = main.parentElement;
  const box = main.getBoundingClientRect();
  const top = Math.max(0, box.top);
  const layer = Object.assign(document.createElement('div'), { className: `lowering${app.matches('.app-plain') ? '' : ' lowering-inside'}`, inert: true });
  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, { top: `${top}px`, left: `${box.left}px`, width: `${box.width}px` });
  const shift = document.createElement('div');
  shift.style.marginTop = `${box.top - top}px`; // it may be scrolled
  const frame = app.cloneNode(false);
  const inner = main.cloneNode(false);
  const copy = page.cloneNode(true);
  quietRadios(copy);
  inner.append(copy);
  frame.append(inner);
  shift.append(frame);
  layer.append(shift);
  document.body.append(layer);
  return layer;
}

function lift(page) {
  const isReal = page.matches('.reader'); // a copy of a book would be empty: it has frames and canvases
  const layer = isReal ? page : copyOf(page);
  if (isReal) page.classList.add('reader-lowering');
  else page.style.visibility = 'hidden';
  now = { page, layer, isReal, under: layUnder(), moved: 0, speed: 0, leaves: false };
  return now;
}

function put(one) {
  if (one.isReal) {
    one.motion?.cancel();
    one.page.classList.remove('reader-lowering');
    one.page.style.translate = '';
  } else one.layer.remove();
  one.page.style.visibility = '';
  if (now === one) now = null;
}

const slide = (one, to, duration, easing) => {
  one.motion = one.layer.animate([{ translate: `0 ${one.moved}px` }, { translate: to }], { duration, easing, fill: 'forwards' });
  return one.motion.finished.catch(() => {});
};

// go = change the page. without it the page is being changed already
export function lowerPage(page, go) {
  if (now?.leaves) return;
  if (!page || isStill()) {
    if (now) {
      now.under.take();
      put(now);
    }
    return go?.();
  }
  const one = now ?? lift(page);
  one.leaves = true;
  const time = one.moved ? Math.max(180, timeAway(innerHeight - one.moved, one.speed)) : TIME;
  const fall = () => slide(one, '0 100vh', time, one.moved ? 'cubic-bezier(0.25, 0.6, 0.45, 1)' : 'cubic-bezier(0.4, 0, 0.3, 1)');
  // after the button of the phone the former page is drawn at once, a motion begun before that would jump
  const gone = go ? fall() : new Promise((done) => requestAnimationFrame(() => setTimeout(done))).then(fall);
  // the first picture of the motion goes out before the former page is counted, then the graphics card moves it alone
  if (go && !one.isReal) requestAnimationFrame(() => setTimeout(go));
  gone.then(async () => {
    if (one.isReal) go?.();
    else one.layer.remove();
    await one.under.hand();
    put(one);
  });
}

// something inside is scrolled or open, the finger writes there, or the cover is still on its way to this page
function isBusy(target, page) {
  if (target.closest?.(NOT_A_HANDLE) || document.querySelector('dialog[open], .held, .flying')) return true;
  for (let one = target; one && one !== page; one = one.parentElement) if (one.scrollTop > 0) return true;
  return false;
}

// a finger that goes down takes the page with it. handle = the page or its upper bar, leave = go where the link "Back" leads
export function pullDown(handle, leave) {
  const page = handle.closest('.reader') ?? handle.closest('main > *');
  let drag = null; // { x, y, on, points }
  function start(e) {
    const { clientX: x, clientY: y } = e.touches[0];
    if (drag?.on) rest();
    const free = e.touches.length === 1 && !now && scrollY <= 0 && !isBusy(e.target, page) && page.querySelector('[data-back]');
    drag = free ? { x, y, on: false, points: [] } : null;
  }
  function move(e) {
    if (!drag) return;
    const { clientX, clientY } = e.touches[0];
    const down = clientY - drag.y;
    if (!drag.on) {
      if (Math.hypot(clientX - drag.x, down) < START) {
        // a phone starts its own scrolling after the first move that was not taken, and the finger is lost then
        if (down > Math.abs(clientX - drag.x) && e.cancelable) e.preventDefault();
        return;
      }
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
    const one = now;
    if (!one || one.leaves) return;
    slide(one, '0 0', BACK, 'cubic-bezier(0.32, 0.72, 0, 1)').then(() => {
      one.under.take();
      put(one);
    });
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
    const link = page.querySelector('[data-back]');
    lowerPage(page, () => leave(link));
  }
  handle.addEventListener('touchstart', start, { passive: true });
  handle.addEventListener('touchmove', move, { passive: false });
  handle.addEventListener('touchend', end);
  handle.addEventListener('touchcancel', end);
  return () => {
    handle.removeEventListener('touchstart', start);
    handle.removeEventListener('touchmove', move);
    handle.removeEventListener('touchend', end);
    handle.removeEventListener('touchcancel', end);
    if (now?.page !== page || now.leaves) return;
    now.under.take();
    put(now);
  };
}
