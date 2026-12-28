// SPDX-License-Identifier: AGPL-3.0-or-later
// liquid glass: a shine that follows the pointer, and a simple glass for a computer that is too slow for the real one
import { isStill } from './moves.js';

const PANELS = '.sidebar, .popover, .dialog, .picked-bar';
const OPENED = '.popover:not([hidden]), .dialog[open], .picked-bar';
const WATCHED = 2000; // ms after the first window is opened
const LEAST = 30; // frames, fewer of them say nothing

// frames = how long each of them was, ms. a steady 33 is a cap of 30 frames a second, not weakness
export function isWeak(frames) {
  if (frames.length < LEAST) return false;
  return frames.toSorted((a, b) => a - b)[Math.floor(frames.length * 0.95)] > 50;
}
export const isEnough = (frames) => frames.length >= LEAST && frames.reduce((sum, one) => sum + one, 0) >= WATCHED;

const hasGlass = () => document.documentElement.matches('[data-glass]:not([data-simple])');

function watchSpeed() {
  let frame;
  const opened = new MutationObserver(() => {
    if (!hasGlass() || !document.querySelector(OPENED)) return;
    opened.disconnect();
    const frames = [];
    let before;
    const count = (now) => {
      if (before) frames.push(now - before);
      before = now;
      if (!isEnough(frames)) frame = requestAnimationFrame(count);
      else if (isWeak(frames)) document.documentElement.setAttribute('data-simple', ''); // until the program is closed
    };
    frame = requestAnimationFrame(count);
  });
  opened.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'hidden'] });
  return () => { opened.disconnect(); cancelAnimationFrame(frame); };
}

function watchPointer() {
  const light = Object.assign(document.createElement('div'), { className: 'glass-light', ariaHidden: 'true' });
  const spot = light.appendChild(document.createElement('div'));
  let frame = 0;
  let last;
  const move = () => {
    frame = 0;
    const found = last.target.closest?.(PANELS);
    const panel = found && !found.closest('.reader') && hasGlass() && !isStill() ? found : null;
    light.classList.toggle('on', Boolean(panel));
    if (!panel) return;
    if (light.parentNode !== panel) panel.append(light);
    const box = panel.getBoundingClientRect();
    const zoom = box.width / panel.offsetWidth || 1;
    light.style.translate = `0 ${panel.scrollTop}px`; // the window can be scrolled, the glass stays
    spot.style.transform = `translate(${(last.x - box.left) / zoom}px, ${(last.y - box.top) / zoom}px)`;
  };
  const onMove = ({ target, clientX: x, clientY: y, pointerType }) => {
    if (pointerType === 'touch') return;
    last = { target, x, y };
    frame ||= requestAnimationFrame(move);
  };
  const onLeave = () => light.classList.remove('on');
  // the bent edge belongs to the window, not to the text that is scrolled in it
  const onScroll = ({ target }) => {
    if (target.matches?.(PANELS)) target.toggleAttribute('data-scrolled', target.scrollTop > 0);
  };
  document.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  document.addEventListener('scroll', onScroll, { passive: true, capture: true });
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    document.removeEventListener('scroll', onScroll, { capture: true });
    light.remove();
  };
}

export function watchGlass() {
  const ends = [watchSpeed(), watchPointer()];
  return () => ends.forEach((end) => end());
}
