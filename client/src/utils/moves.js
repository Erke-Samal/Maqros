// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// motion that css cannot do alone. only transform and opacity are moved, the graphics card does it without the page.
// all of it is off on electronic ink, when the reader switched it off, and when the system asks for less motion
import { isSheet } from './sheets.js';
import { foldInto } from './unfold.js';

export const isStill = () => {
  const root = document.documentElement;
  return root.hasAttribute('data-eink') || root.hasAttribute('data-still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
};

const valueOf = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
// how the theme moves, see STYLES_OF in themes.js
export const themeTime = () => Number.parseFloat(valueOf('--time'));
const pace = (share) => ({ duration: (themeTime() || 200) * share, easing: valueOf('--ease') || 'ease-out' });
const WAIT = 400; // ms, a slow page is shown without waiting for its cover

// something new is found by the selector, or it takes too long
const drawn = (selector, find = () => document.querySelector(selector)) => new Promise((resolve) => {
  const until = Date.now() + WAIT;
  const look = () => {
    const found = find();
    if (found || Date.now() > until) resolve(found);
    else setTimeout(look, 16);
  };
  setTimeout(look, 16);
});

// the pressed cover flies to its place on the page of the book, the page appears under it. a view transition would take a
// picture of the whole window twice and hold everything still until the page is loaded. go = change the page
export async function growCover(link, go) {
  const cover = link?.querySelector('.cover');
  const from = cover?.getBoundingClientRect();
  if (!from?.width || isStill()) return go();
  const copy = cover.cloneNode(true);
  copy.classList.add('flying');
  copy.inert = true;
  Object.assign(copy.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, maxHeight: 'none' });
  document.body.append(copy);
  go();
  const place = await drawn('.book-page .book-cover .cover');
  const to = place?.getBoundingClientRect();
  if (!to?.width) return copy.remove();
  place.style.visibility = 'hidden';
  const move = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`;
  await copy.animate([{ transform: 'none' }, { transform: move }], { duration: 340, easing: 'cubic-bezier(0.3, 0, 0.1, 1)', fill: 'forwards' }).finished.catch(() => {});
  place.style.visibility = '';
  requestAnimationFrame(() => copy.remove());
}

// the whole page gets other colors at once. every button would fade by itself at another pace, and a slow phone counts all of
// them for every frame. after it the page is painted from the beginning: an engine keeps old pieces of the layers behind glass
// until something is scrolled
let settling = 0;
export function calmly(change) {
  const root = document.documentElement;
  const mine = ++settling;
  root.setAttribute('data-changing', '');
  change();
  const later = globalThis.requestAnimationFrame ?? setTimeout;
  later(() => later(() => mine === settling && root.removeAttribute('data-changing')));
}

const FASTER = 1.25; // nobody waits for a window that is not needed any more

// the way it came, backwards: the same css animation, see .ghost in index.css. null = it came without one
export function goBack(copy) {
  const [way] = copy.getAnimations().filter((one) => one.animationName);
  if (!way) return null;
  way.playbackRate = FASTER;
  return way;
}

// a window that React has just removed goes away as it came: a copy of it stays for a moment
export function fadeOut(element) {
  if (!element?.isConnected || isStill()) return;
  const box = element.getBoundingClientRect();
  if (!box.width || box.top >= window.innerHeight) return; // a finger has already moved it away
  const copy = element.cloneNode(true);
  copy.inert = true;
  copy.classList.add('ghost');
  // a finger has pulled this one aside: it goes on from there
  const pulled = isSheet(element) && element.style.translate;
  const leave = () => {
    if (!pulled) copy.style.animation = '';
    return (!pulled && (foldInto(element, copy) ?? goBack(copy))) || copy.animate(pulled ? [{ translate: pulled }, { translate: '0 100%' }] : [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
  };
  copy.querySelectorAll('[id]').forEach((one) => one.removeAttribute('id'));
  if (element.matches('dialog')) {
    const scroll = element.scrollTop;
    // two layers: glass inside a layer that fades would lose what is behind it
    const shade = Object.assign(document.createElement('div'), { className: 'ghost-shade', inert: true });
    const moved = Number.parseFloat(element.style.translate.split(' ')[1]) || 0; // by the finger
    Object.assign(copy.style, { position: 'fixed', margin: 0, left: `${box.left}px`, top: `${box.top - moved}px`, width: `${box.width}px`, height: `${box.height}px`, maxHeight: 'none' });
    document.body.append(shade, copy);
    copy.scrollTop = scroll;
    const way = leave();
    shade.animate([{ opacity: 1 }, { opacity: 0 }], { duration: way.effect.getComputedTiming().endTime / way.playbackRate, easing: 'ease-out', fill: 'forwards' });
    way.finished.catch(() => {}).finally(() => { shade.remove(); copy.remove(); });
  } else {
    const parent = element.parentNode;
    parent.append(copy); // the same place and the same rules
    leave().finished.catch(() => {}).finally(() => copy.remove());
  }
}

// the mark of the chosen button slides from the old button to the new one. it is ::before of the button, see index.css
export function watchMarks() {
  if (typeof MutationObserver === 'undefined') return () => {};
  const isOn = (value) => value !== null && value !== 'false';
  const observer = new MutationObserver((records) => {
    if (isStill()) return;
    const groups = new Map();
    for (const { target, attributeName, oldValue } of records) {
      const group = target.closest('.segmented, .tabs, .sidebar');
      const now = isOn(target.getAttribute(attributeName));
      if (!group || now === isOn(oldValue)) continue;
      groups.set(group, { ...groups.get(group), [now ? 'to' : 'from']: target });
    }
    for (const { from, to } of groups.values()) {
      if (!from || !to || from === to) continue;
      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      if (!a.width || !b.width) continue;
      const zoom = b.width / to.offsetWidth || 1;
      to.animate(
        [{ transform: `translate(${(a.left - b.left) / zoom}px, ${(a.top - b.top) / zoom}px) scale(${a.width / b.width}, 1)` }, { transform: 'none' }],
        { ...pace(1.15), pseudoElement: '::before' },
      );
    }
  });
  observer.observe(document.body, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['aria-pressed', 'aria-current'] });
  return () => observer.disconnect();
}

// a click that must open a new window or tab is left to the browser
export const isPlainClick = (e) => e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
