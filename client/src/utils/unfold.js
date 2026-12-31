// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a window comes from the side of the button that opened it and goes back there. it is painted once, with its background and
// everything inside, and then only becomes a little bigger and visible. a sheet of a phone comes from the edge of the screen
import { isSheet } from './sheets.js';

const FRESH = 800; // ms, a window that comes later than this was not opened by the press
const SMALL = 0.96;

let pressed = null; // { button, box, at }
const origins = new WeakMap(); // window → its button
const running = new WeakMap(); // window → its last animation

// a press of Enter on a button is a click too. any other key opens its window without a button
export function watchPresses() {
  const onClick = (e) => {
    const button = e.target instanceof Element ? e.target.closest('button, a, summary, [role="button"]') : null;
    const box = button?.getBoundingClientRect();
    pressed = box?.width ? { button, box, at: performance.now() } : null;
  };
  const onKey = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') pressed = null;
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
  };
}

// from = the button, to = the window, both on the screen. the point of the window that is nearest to the middle of the
// button, in parts of the window: it stands still while the rest grows
export function originOf(from, to) {
  const part = (at, start, size) => Math.min(1, Math.max(0, (at - start) / size));
  return { x: part(from.left + from.width / 2, to.left, to.width), y: part(from.top + from.height / 2, to.top, to.height) };
}

const timeOf = () => {
  const time = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--time')) || 200;
  return Math.min(220, Math.max(140, time * 0.9));
};

// back = the window closes
function play(element, box, from, back) {
  const sheet = isSheet(element);
  const { x, y } = originOf(from, box);
  const transformOrigin = `${(x * 100).toFixed(1)}% ${(y * 100).toFixed(1)}%`;
  const frames = sheet
    ? [{ translate: '0 100%' }, { translate: '0 0' }]
    : [{ transformOrigin, transform: `scale(${SMALL})`, opacity: 0 }, { transformOrigin, transform: 'none', opacity: 1 }];
  const time = sheet ? 300 : timeOf();
  const one = element.animate(back ? frames.reverse() : frames, {
    duration: back ? time * 0.7 : time,
    easing: back ? 'cubic-bezier(0.4, 0, 0.8, 0.4)' : sheet ? 'cubic-bezier(0.32, 0.72, 0, 1)' : 'cubic-bezier(0.2, 0.7, 0.2, 1)',
    fill: back ? 'forwards' : 'none',
  });
  running.get(element)?.cancel();
  running.set(element, one);
  return one;
}

// the window has just come. it does nothing when no button opened it
export function unfold(element, still) {
  running.get(element)?.cancel(); // a window that stays on the page was left closed by it
  running.delete(element);
  if (still || !pressed || performance.now() - pressed.at > FRESH || element.contains(pressed.button)) return;
  const before = element.style.animation;
  element.style.animation = 'none'; // the usual way in
  const box = element.getBoundingClientRect();
  if (!box.width) {
    element.style.animation = before;
    return;
  }
  origins.set(element, pressed.button);
  play(element, box, pressed.box, false);
}

// copy = what is seen while it goes away. null = the button is not there any more
export function foldInto(element, copy = element) {
  const button = origins.get(element);
  const to = button?.isConnected && button.getBoundingClientRect();
  if (!to?.width || to.bottom < 0 || to.top > window.innerHeight || to.right < 0 || to.left > window.innerWidth) return null;
  copy.style.animation = 'none';
  return play(copy, copy.getBoundingClientRect(), to, true);
}
