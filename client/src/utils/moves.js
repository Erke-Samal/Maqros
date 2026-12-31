// SPDX-License-Identifier: AGPL-3.0-or-later
// motion that css cannot do alone. only transform and opacity are moved, the graphics card does it without the page.
// all of it is off on electronic ink, when the reader switched it off, and when the system asks for less motion
import { isSheet } from './sheets.js';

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

// one look melts into another one
export function melt(change) {
  if (!document.startViewTransition || isStill() || document.visibilityState === 'hidden') return change();
  document.startViewTransition(change);
}

// a window that React has just removed fades away: a copy of it stays for a moment
export function fadeOut(element) {
  if (!element?.isConnected || isStill()) return;
  const box = element.getBoundingClientRect();
  if (!box.width || box.top >= window.innerHeight) return; // a finger has already moved it away
  const copy = element.cloneNode(true);
  copy.inert = true;
  copy.classList.add('ghost');
  const sheet = isSheet(element);
  const away = [{ translate: element.style.translate || '0 0' }, { translate: '0 100%' }];
  const slide = { duration: 220, easing: 'cubic-bezier(0.4, 0, 0.8, 0.6)', fill: 'forwards' };
  copy.querySelectorAll('[id]').forEach((one) => one.removeAttribute('id'));
  if (element.matches('dialog')) {
    const scroll = element.scrollTop;
    // two layers: glass inside a layer that fades would lose what is behind it
    const shade = Object.assign(document.createElement('div'), { className: 'ghost-shade', inert: true });
    const moved = Number.parseFloat(element.style.translate.split(' ')[1]) || 0; // by the finger
    Object.assign(copy.style, { position: 'fixed', margin: 0, left: `${box.left}px`, top: `${box.top - moved}px`, width: `${box.width}px`, height: `${box.height}px`, maxHeight: 'none' });
    document.body.append(shade, copy);
    copy.scrollTop = scroll;
    const how = { duration: 130, easing: 'ease-out', fill: 'forwards' };
    shade.animate([{ opacity: 1 }, { opacity: 0 }], how);
    (sheet ? copy.animate(away, slide) : copy.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.985 }], how)).finished.finally(() => { shade.remove(); copy.remove(); });
  } else {
    const parent = element.parentNode;
    parent.append(copy); // the same place and the same rules
    (sheet ? copy.animate(away, slide) : copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-4px) scale(0.985)' }], { duration: 120, easing: 'ease-out', fill: 'forwards' })).finished.finally(() => copy.remove());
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
