// SPDX-License-Identifier: AGPL-3.0-or-later
// a window opened by a button grows out of this button and goes back into it. at first it is a plate of the size, the place
// and the corners of the button. what is inside comes when the plate is almost a window, so nobody sees stretched letters

const FRESH = 800; // ms, a window that comes later than this was not opened by the press

let pressed = null; // { button, box, radius, at }
const origins = new WeakMap(); // window → its button
const running = new WeakMap(); // window → its last animations

const radiusOf = (element, box) => {
  const value = getComputedStyle(element).borderTopLeftRadius;
  const px = value.endsWith('%') ? (Number.parseFloat(value) / 100) * box.height : Number.parseFloat(value) || 0;
  return Math.min(px, box.height / 2, box.width / 2);
};

// a press of Enter on a button is a click too. any other key opens its window without a button
export function watchPresses() {
  const onClick = (e) => {
    const button = e.target instanceof Element ? e.target.closest('button, a, summary, [role="button"]') : null;
    const box = button?.getBoundingClientRect();
    pressed = box?.width ? { button, box, radius: radiusOf(button, box), at: performance.now() } : null;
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

// from = the button, to = the window, both on the screen. how to press the window together so that it lies on the button.
// a button wider than its window only gives the middle of itself
export function plateOf(from, to) {
  const width = Math.min(from.width, to.width);
  const height = Math.min(from.height, to.height);
  return { x: from.left + (from.width - width) / 2 - to.left, y: from.top + (from.height - height) / 2 - to.top, across: width / to.width, down: height / to.height };
}

const timeOf = () => {
  const time = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--time')) || 200;
  return Math.min(440, Math.max(260, time * 1.6));
};

// back = the window closes
function play(element, box, from, radius, back) {
  const zoom = box.width / element.offsetWidth || 1; // the size of the program: lengths inside it are multiplied by it
  const { x, y, across, down } = plateOf(from, box);
  const px = (value) => `${(value / zoom).toFixed(1)}px`;
  const way = (frames, easing) => ({
    frames: back ? frames.toReversed().map(({ offset, ...one }) => ({ ...one, ...(offset && { offset: 1 - offset }) })) : frames,
    timing: { duration: timeOf() * (back ? 0.75 : 1), easing, fill: back ? 'forwards' : 'none' },
  });
  const run = (one, { frames, timing }) => one.animate(frames, timing);
  const origin = { transformOrigin: '0 0' };
  const grow = way([
    { ...origin, transform: `translate(${px(x)}, ${px(y)}) scale(${across.toFixed(4)}, ${down.toFixed(4)})` },
    { ...origin, transform: 'none' },
  ], back ? 'cubic-bezier(0.5, 0, 0.3, 1)' : 'cubic-bezier(0.3, 0.3, 0.1, 1)');
  // a graphics card cannot bend corners alone: together with the size they would paint the whole window again for every frame.
  // so they are apart and change only a few times
  const corners = way([
    { borderRadius: `${px(radius / across)} / ${px(radius / down)}` },
    { borderRadius: getComputedStyle(element).borderRadius, offset: back ? 0.6 : 0.5 },
    { borderRadius: getComputedStyle(element).borderRadius },
  ], 'steps(6)');
  const seen = way([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1 }], 'linear');
  const inside = way([{ opacity: 0 }, { opacity: 0, offset: 0.25 }, { opacity: 1, offset: 0.7 }, { opacity: 1 }], 'linear');
  const all = [run(element, grow), run(element, corners), run(element, seen), ...[...element.children].map((child) => run(child, inside))];
  running.get(element)?.forEach((one) => one.cancel());
  running.set(element, all);
  element.toggleAttribute('data-moving', true);
  all[0].finished.catch(() => {}).finally(() => running.get(element) === all && element.removeAttribute('data-moving'));
  return all[0];
}

// the window has just come. it does nothing when no button opened it
export function unfold(element, still) {
  running.get(element)?.forEach((one) => one.cancel()); // a window that stays on the page was left closed by them
  running.delete(element);
  element.removeAttribute('data-moving');
  if (still || !pressed || performance.now() - pressed.at > FRESH || element.contains(pressed.button)) return;
  const before = element.style.animation;
  element.style.animation = 'none'; // the usual way in
  const box = element.getBoundingClientRect();
  if (!box.width) {
    element.style.animation = before;
    return;
  }
  origins.set(element, pressed.button);
  play(element, box, pressed.box, pressed.radius, false);
}

// copy = what is seen while it goes away. null = the button is not there any more
export function foldInto(element, copy = element) {
  const button = origins.get(element);
  const to = button?.isConnected && button.getBoundingClientRect();
  if (!to?.width || to.bottom < 0 || to.top > window.innerHeight || to.right < 0 || to.left > window.innerWidth) return null;
  copy.style.animation = 'none';
  return play(copy, copy.getBoundingClientRect(), to, radiusOf(button, to), true);
}
