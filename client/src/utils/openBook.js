// SPDX-License-Identifier: AGPL-3.0-or-later
// a book opens from its cover on the shelf and goes back there. the library melts into the color of the paper, the cover
// rises a little and swings open at its own place, the page under it grows to the whole window. the real page is loaded
// under it meanwhile. the cover itself almost does not grow, so it is never blurred
import { isStill, themeTime } from './moves.js';

const VEIL = 130; // the page is changed only under the paper, so nobody sees how it is done
const CLOSE = 300;
const EASE = 'cubic-bezier(0.3, 0.1, 0.1, 1)'; // starts at once and stops softly
const LONGEST = 900; // ms, a slow book shows honestly that it is loading
const BIGGER = 1.12;

// a page of the size of the window that lies exactly on the cover
export const pageFrom = (box, width, height) => `translate(${box.left}px, ${box.top}px) scale(${box.width / width}, ${box.height / height})`;
// how much a cover can grow and stay sharp. a drawn one has no picture, its width is 0
export const coverScale = (box, naturalWidth, density) => (naturalWidth ? Math.min(BIGGER, Math.max(1, naturalWidth / (box.width * density))) : BIGGER);

// every theme has its own pace, but a book never flies and never makes anybody wait
export const openTime = (time) => Math.min(480, Math.max(360, (time || 200) + 200));

let now = null; // { layer, timer, show }

function clear() {
  clearTimeout(now?.timer);
  now?.layer.remove();
  now = null;
}

function add(tag, className, parent, style) {
  const element = Object.assign(document.createElement(tag), { className });
  Object.assign(element.style, style);
  parent.append(element);
  return element;
}

function start(paper) {
  clear();
  const layer = add('div', 'opening', document.body);
  layer.setAttribute('aria-hidden', 'true');
  const veil = add('div', 'opening-veil', layer, { background: paper });
  now = { layer };
  return { layer, veil };
}

// the page and the cover over it, both at the place of the cover on the shelf
function putBook(layer, cover, box, paper) {
  const page = add('div', 'opening-page', layer, { background: paper });
  const copy = cover.cloneNode(true);
  Object.assign(copy.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, maxHeight: 'none', viewTransitionName: 'none' });
  layer.append(copy);
  const scale = coverScale(box, cover.querySelector('img')?.naturalWidth ?? 0, devicePixelRatio);
  const turned = (up, by, angle) => `translateY(${up}px) scale(${by}) perspective(${box.width * 6}px) rotateY(${angle}deg)`;
  return {
    page,
    copy,
    small: pageFrom(box, innerWidth, innerHeight),
    // from a closed book on the shelf to an open one.
    swing: (time) => [
      { transform: turned(0, 1, 0), opacity: 1, easing: 'ease-out' },
      { transform: turned(-6, scale, 0), opacity: 1, offset: 100 / time, easing: 'ease-in-out' },
      { opacity: 1, offset: (100 + 260 * 0.6) / time },
      { transform: turned(-6, scale, -105), opacity: 0, offset: 360 / time },
      { transform: turned(-6, scale, -105), opacity: 0 },
    ],
  };
}

const isSeen = (box) => box.width > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
const fade = (element, from, to, duration) => element.animate([{ opacity: from }, { opacity: to }], { duration, easing: 'ease-out', fill: 'both' });

// go = change the page
export function openBook(cover, paper, go) {
  if (now?.waits) return; // the second press of a double click
  const box = cover?.getBoundingClientRect();
  if (!box || !isSeen(box) || isStill()) return go();
  const { layer, veil } = start(paper);
  const { page, copy, small, swing } = putBook(layer, cover, box, paper);
  const time = openTime(themeTime());
  fade(veil, 0, 1, VEIL);
  copy.animate(swing(time), { duration: time, fill: 'both' });
  const grown = page.animate([{ transform: small }, { transform: 'none' }], { delay: 100, duration: time - 100, easing: EASE, fill: 'both' }).finished.catch(() => {});
  now.show = () => {
    // before the page is changed this is the news of the book that was closed a moment ago, it must not stop the timer with go
    if (now?.layer !== layer || now.waits) return;
    clearTimeout(now.timer);
    now.show = undefined;
    grown.then(() => fade(layer, 1, 0, 150).finished).catch(() => {}).finally(() => now?.layer === layer && clear());
  };
  now.waits = true;
  now.timer = setTimeout(() => {
    now.waits = false;
    layer.style.pointerEvents = 'none';
    now.timer = setTimeout(now.show, LONGEST);
    go();
  }, VEIL);
}

// the page of the book is drawn, or it is known that it will not be
export const bookIsReady = () => now?.show?.();

// find = the cover in the library when it is drawn
export async function closeBook(find, paper, go) {
  if (now?.waits) return;
  if (isStill()) return go();
  const { layer, veil } = start(paper);
  const isMine = () => now?.layer === layer;
  now.waits = true;
  await fade(veil, 0, 1, 80).finished.catch(() => {});
  now.waits = false;
  layer.style.pointerEvents = 'none';
  go();
  const until = Date.now() + 350;
  let cover;
  do {
    await new Promise((resolve) => setTimeout(resolve, 16));
    cover = find();
  } while (!cover && Date.now() < until);
  if (!isMine()) return;
  const box = cover?.getBoundingClientRect();
  if (box && isSeen(box)) {
    const { page, copy, small, swing } = putBook(layer, cover, box, paper);
    page.animate([{ transform: 'none' }, { transform: small }], { duration: CLOSE * 0.76, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'both' });
    copy.animate(swing(420), { duration: CLOSE, direction: 'reverse', fill: 'both' });
  }
  veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: box ? CLOSE : 160, easing: 'ease-in-out', fill: 'both' }).finished.catch(() => {}).finally(() => isMine() && clear());
}
