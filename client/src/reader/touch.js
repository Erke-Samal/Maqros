// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// fingers on the pages of a book. a tap at the side turns the page, a tap in the middle hides the bars.
// pages of a file (pdf, djvu, comics) also follow the finger, normal text does it in the engine itself
import { speedOf, SURE, swiped } from './swipe.js';

const SIDE = 0.28; // part of the screen

const middle = ([a, b]) => ({ x: (a.screenX + b.screenX) / 2, y: (a.screenY + b.screenY) / 2 });
const distance = ([a, b]) => Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY);

// place of a click on the screen of the app. the pages are iframes and count from their own corner. up = the upper and the lower
// part of the screen turn the pages, not its sides
export function sideOf(e, host, up) {
  const { left, top, width, height } = host.getBoundingClientRect();
  const iframe = e.view?.frameElement;
  let x = e.clientX;
  let y = e.clientY;
  if (iframe) {
    const frame = iframe.getBoundingClientRect();
    x = frame.left + x * (frame.width / iframe.offsetWidth || 1);
    y = frame.top + y * (frame.height / iframe.offsetHeight || 1);
  }
  const part = up ? (y - top) / height : (x - left) / width;
  if (part < SIDE) return -1;
  return part > 1 - SIDE ? 1 : 0;
}

// getBox gives the element with the pages, its drag(x, smooth) moves them to the side. onSwipe(side) returns a promise, onPinch(ratio, point) is called once at the end.
// isUp = pages are turned up and down, isLive = a page follows the finger, without it only the end of the swipe counts
export function createTouch({ getBox, isFixed, canSwipe = isFixed, isUp = () => false, isLive = () => true, isBusy, onSwipe, onPinch }) {
  let start = null;
  let leaving = 0; // pages that are on their way out
  let last = Promise.resolve();

  function begin(e) {
    const box = getBox();
    if (!box) return;
    box.hurry?.();
    const [touch] = e.touches;
    if (e.touches.length === 2) {
      if (start?.dx && !leaving) box.drag(0);
      start = { fingers: distance(e.touches), at: middle(e.touches), ratio: 1 };
    } else if (e.touches.length === 1) {
      const up = isUp();
      const [before, whole, seen] = up ? [box.scrollTop, box.scrollHeight, box.clientHeight] : [box.scrollLeft, box.scrollWidth, box.clientWidth];
      start = { x: touch.screenX, y: touch.screenY, up, dx: 0, moves: [{ at: 0, t: e.timeStamp ?? 0 }], left: before < 4, right: whole - seen - before < 4 };
    } else start = null;
  }

  function follow(e) {
    const box = getBox();
    if (!start || !box) return;
    if (start.fingers) {
      if (e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault(); // the program itself must not get bigger
      start.ratio = distance(e.touches) / start.fingers;
      if (!isFixed()) return;
      const { left, top } = box.getBoundingClientRect();
      start.point ??= { x: start.at.x - window.screenX - left, y: start.at.y - window.screenY - top };
      box.style.transformOrigin = `${start.point.x}px ${start.point.y}px`;
      box.style.transform = `scale(${start.ratio})`;
      return;
    }
    if (!canSwipe() || isBusy()) return;
    const byX = e.touches[0].screenX - start.x;
    const byY = e.touches[0].screenY - start.y;
    const [dx, dy] = start.up ? [byY, byX] : [byX, byY]; // along the way of the pages, and across it
    // the first centimetre decides: this is a swipe or the page is being moved up and down
    if (!start.sure) {
      if (Math.hypot(dx, dy) < SURE) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.3 || !(dx > 0 ? start.left : start.right)) {
        start = null;
        return;
      }
      start.sure = true;
    }
    if (e.cancelable) e.preventDefault();
    start.dx = dx;
    start.moves.push({ at: dx, t: e.timeStamp ?? 0 });
    if (!leaving && isLive()) box.drag(dx); // a new swipe can start before the old page is away
  }

  async function end(e) {
    const box = getBox();
    const was = start;
    if (!was || !box) return;
    if (was.fingers) {
      if (e.touches.length) return; // the second finger is still there
      start = null;
      if (isFixed()) {
        box.style.transform = '';
        box.style.transformOrigin = '';
      }
      if (e.type !== 'touchcancel' && Math.abs(was.ratio - 1) > 0.04) onPinch(was.ratio, was.point);
      return;
    }
    if (e.type === 'touchend' && !was.dx) follow({ touches: e.changedTouches }); // so fast that there was no move
    start = null;
    if ((was.dx || leaving) && e.cancelable) e.preventDefault(); // the browser can take a very fast swipe for a tap
    if (!was.dx) return;
    if (e.type === 'touchcancel' || !swiped(was.dx, speedOf(was.moves, e.timeStamp), was.up ? box.clientHeight : box.clientWidth)) {
      if (!leaving && isLive()) box.drag(0, true);
      return;
    }
    leaving += 1;
    last = last.then(() => leave(box, Math.sign(was.dx)));
    await last;
  }

  async function leave(box, side) {
    try {
      if (isLive()) await box.drag(side * box.clientWidth, true);
      await onSwipe(-side);
    } catch (err) {
      console.error(err); // the next swipe must work anyway
    }
    leaving -= 1;
    if (!leaving && isLive()) await box.drag(0, true); // a page that was not ready comes in now. at the end of the book the old one comes back
  }

  const events = { touchstart: begin, touchmove: follow, touchend: end, touchcancel: end };
  return {
    listen(target) {
      (target.documentElement ?? target).style.touchAction = 'pan-x pan-y'; // two fingers are for the book, not for the whole program
      Object.entries(events).forEach(([name, on]) => target.addEventListener(name, on, { passive: name === 'touchstart' }));
    },
    stop: (target) => Object.entries(events).forEach(([name, on]) => target.removeEventListener(name, on)),
  };
}
