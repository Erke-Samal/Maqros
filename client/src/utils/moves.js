// SPDX-License-Identifier: AGPL-3.0-or-later
// motion that css cannot do alone. all of it is off on electronic ink and when the system asks for less motion
export const isStill = () => document.documentElement.hasAttribute('data-eink') || matchMedia('(prefers-reduced-motion: reduce)').matches;

const WAIT = 400; // ms, a slow page is shown without waiting for its cover

// the new page is drawn when something new is found by the selector
const drawn = (selector) => new Promise((resolve) => {
  const until = Date.now() + WAIT;
  const look = () => (document.querySelector(selector) || Date.now() > until ? resolve() : setTimeout(look, 16));
  setTimeout(look, 16);
});

// the pressed cover grows into the cover of the page of the book. go = change the page
// a book itself is opened without it: the picture of the old page takes time, and the text would be measured under it
export function growCover(link, go) {
  const cover = link?.querySelector('.cover');
  if (!cover || !document.startViewTransition || isStill()) return go();
  cover.style.viewTransitionName = 'book-cover';
  document.startViewTransition(() => {
    go();
    return drawn('.book-page');
  }).finished.finally(() => {
    cover.style.viewTransitionName = '';
  });
}

// a page of a book moves a little to the side when it is turned. forward = to the next one
export function shiftPage(element, forward, rtl) {
  if (!element?.animate || isStill()) return;
  const from = (forward ? 1 : -1) * (rtl ? -1 : 1) * 18;
  element.animate([{ transform: `translateX(${from}px)`, opacity: 0.35 }, { transform: 'none', opacity: 1 }], { duration: 170, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
}

// a click that must open a new window or tab is left to the browser
export const isPlainClick = (e) => e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
