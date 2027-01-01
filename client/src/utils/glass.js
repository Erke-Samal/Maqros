// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// liquid glass: the bent edge of every window, a shine that follows the pointer, and a simple glass for a computer that is
// too slow for the real one
import { lightFrom, RIM, rimFile } from './lens.js';
import { isStill } from './moves.js';
import { isSheet } from './sheets.js';

const PANELS = '.sidebar, .popover, .dialog, .picked-bar, .listen-bar';
const OPENED = '.popover:not([hidden]), .dialog[open], .picked-bar, .listen-bar';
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
  document.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    light.remove();
  };
}

// every window gets its own edge: it depends on the size and on what is behind it
const KEPT = 16; // pictures of edges, so a menu that is opened again has its edge at once
function watchEdges() {
  const seen = new Map(); // window -> key of its edge
  const pictures = new Map(); // key -> address
  let frame = 0;
  let timer;
  let over = false;

  const forget = (panel) => {
    seen.delete(panel);
    sizes.unobserve(panel);
  };

  async function paint(panel) {
    const style = getComputedStyle(document.documentElement);
    const address = ['--picture', '--aurora'].map((name) => style.getPropertyValue(name).match(/url\("?([^")]+)/)?.[1]).find(Boolean);
    const [width, height] = [panel.offsetWidth, panel.offsetHeight];
    if (!address || !width || !height || !hasGlass()) return;
    // where it will stand, not where it is on its way
    const box = { left: panel.offsetLeft, top: panel.offsetTop, width, height, r: Number.parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 0 };
    // a sheet stands on the lower side of the screen, it has no edge there
    if (isSheet(panel)) box.height += box.r + RIM;
    const dark = document.documentElement.dataset.mode === 'dark';
    const view = { width: innerWidth, height: innerHeight };
    const key = JSON.stringify([box, address, dark, view]);
    if (seen.get(panel) === key) return;
    seen.set(panel, key);
    if (!pictures.has(key)) {
      const light = await lightFrom(address).catch(() => null);
      if (!light || over || seen.get(panel) !== key) return;
      const file = await rimFile({ box, view, light, dark, density: Math.min(1.5, devicePixelRatio), height }).catch(() => null);
      if (!file || over) return;
      pictures.set(key, URL.createObjectURL(file));
      if (pictures.size > KEPT) {
        const [old] = [...pictures.keys()].filter((one) => ![...seen.values()].includes(one));
        URL.revokeObjectURL(pictures.get(old));
        pictures.delete(old);
      }
    }
    if (seen.get(panel) === key) panel.style.setProperty('--rim', `url(${pictures.get(key)})`);
  }

  const paintAll = () => {
    clearTimeout(timer);
    timer = setTimeout(() => seen.forEach((_, panel) => paint(panel)), 60); // the window is being stretched
  };
  const sizes = new ResizeObserver((entries) => entries.forEach(({ target }) => (seen.get(target) ? paintAll() : paint(target))));
  const find = () => {
    frame = 0;
    for (const panel of seen.keys()) if (!panel.isConnected) forget(panel);
    if (!hasGlass()) return;
    for (const panel of document.querySelectorAll(PANELS)) {
      if (seen.has(panel) || panel.closest('.reader, .ghost')) continue; // a book is read without games of light
      seen.set(panel, '');
      sizes.observe(panel);
    }
  };
  const added = new MutationObserver(() => { frame ||= requestAnimationFrame(find); });
  added.observe(document.body, { subtree: true, childList: true });
  // another theme or another picture behind the page
  const looks = new MutationObserver(paintAll);
  looks.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-mode', 'data-glass'] });
  find();
  return () => {
    over = true;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    added.disconnect();
    looks.disconnect();
    sizes.disconnect();
    seen.forEach((_, panel) => panel.style.removeProperty('--rim'));
    pictures.forEach((address) => URL.revokeObjectURL(address));
  };
}

export function watchGlass() {
  const ends = [watchSpeed(), watchPointer(), watchEdges()];
  return () => ends.forEach((end) => end());
}
