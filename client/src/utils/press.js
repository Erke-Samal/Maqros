// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// everything that can be pressed goes down under the finger, and light spreads from the place of the touch.
// :active is not enough: a quick tap is over before it is painted, and a page that is being scrolled blinks
const BUTTONS = 'button, summary, a[href], [role="button"], [role="option"]';
const WAIT = 50; // ms, a finger that scrolls has moved by then
const MOVED = 10; // px
const LEAST = 140; // ms, a shorter press is not seen
const GONE = 450; // ms, the light fades and the spring stops

// everything goes down by the same few pixels, so a small button shrinks more than a wide row.
// under a mouse less: its button must not slip away from the pointer that stands on the edge
export const depthOf = (size, finger) => Math.max(finger ? 0.88 : 0.94, 1 - (finger ? 7 : 3) / Math.max(size, 1));

// a book goes down with its cover, the card of a book as a whole
function bodyOf(button) {
  if (button.matches('.now-cover')) return button.closest('.now-book:not(.book-panel)') ?? button;
  return (button.matches('.book-link') && button.querySelector('.cover')) || button;
}

function pressable(target) {
  const button = target.closest?.(BUTTONS);
  if (!button || button.disabled || button.ariaDisabled === 'true' || button.closest('[contenteditable="true"]')) return null;
  const body = bodyOf(button);
  const { width, height } = body.getBoundingClientRect();
  // a link inside of a text is only a word, and something that takes the whole screen is not a button for the eye
  if (getComputedStyle(body).display === 'inline' || (width > innerWidth * 0.7 && height > innerHeight * 0.6)) return null;
  return body;
}

export function feelPresses() {
  let now = null; // { body, x, y, since, timer }
  const gone = new WeakMap(); // the light that is fading
  const show = (press) => {
    const { body, x, y, finger } = press;
    clearTimeout(gone.get(body));
    const { left, top, width, height } = body.getBoundingClientRect();
    const zoom = width / body.offsetWidth || 1; // the size of the interface
    body.style.setProperty('--press-x', `${(x - left) / zoom}px`);
    body.style.setProperty('--press-y', `${(y - top) / zoom}px`);
    body.style.setProperty('--press-far', `${(Math.hypot(width, height) * 1.1) / zoom}px`);
    body.style.setProperty('--press-depth', depthOf(Math.max(width, height), finger).toFixed(3));
    body.dataset.press = 'on';
    press.since = performance.now();
  };
  const letGo = ({ body, since }) => {
    gone.set(body, setTimeout(() => {
      body.dataset.press = 'off';
      gone.set(body, setTimeout(() => {
        delete body.dataset.press;
        for (const name of ['x', 'y', 'far', 'depth']) body.style.removeProperty(`--press-${name}`);
      }, GONE));
    }, Math.max(0, LEAST - (performance.now() - since))));
  };
  const stop = (tapped) => {
    if (!now) return;
    const press = now;
    now = null;
    clearTimeout(press.timer);
    if (!press.since && tapped) show(press); // a tap that was over before the wait
    if (press.since) letGo(press);
  };
  const down = (e) => {
    stop();
    if (!e.isPrimary || e.button > 0) return;
    const body = pressable(e.target);
    if (!body) return;
    const finger = e.pointerType !== 'mouse';
    const press = { body, x: e.clientX, y: e.clientY, finger };
    now = press;
    if (finger) press.timer = setTimeout(show, WAIT, press);
    else show(press);
  };
  const move = (e) => now && e.isPrimary && Math.hypot(e.clientX - now.x, e.clientY - now.y) > MOVED && stop();
  const events = { pointerdown: down, pointermove: move, pointerup: () => stop(true), pointercancel: () => stop() };
  for (const [name, on] of Object.entries(events)) window.addEventListener(name, on, { capture: true, passive: true });
}

// a link or a picture that is held is pulled out of the page together with its address. only what is made to be moved may move
export const holdLinks = (doc) => doc.addEventListener('dragstart', (e) => {
  const thing = e.target.closest?.('a, img, svg');
  if (thing && !thing.closest('[draggable="true"], [contenteditable="true"]')) e.preventDefault();
});
