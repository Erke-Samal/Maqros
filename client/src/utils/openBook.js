// SPDX-License-Identifier: AGPL-3.0-or-later
// a book opens from its cover on the shelf and goes back there. the library melts into the color of the paper, the book
// comes to the middle of the window and its cover swings open. the real page is loaded under it meanwhile
import { isStill } from './moves.js';

const VEIL = 130; // the page is changed only under the paper, so nobody sees how it is done
const OPEN = 440;
const CLOSE = 300;
const EASE = 'cubic-bezier(0.3, 0.1, 0.1, 1)'; // starts at once and stops softly
const LONGEST = 900; // ms, a slow book shows honestly that it is loading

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

// the first page and the cover glued to its left edge, over the place of the cover on the shelf
function putBook(layer, cover, box, paper) {
  const book = add('div', 'opening-book', layer, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, perspective: `${box.width * 6}px` });
  add('div', 'opening-page', book, { background: paper });
  const copy = cover.cloneNode(true);
  Object.assign(copy.style, { width: '100%', height: '100%', maxHeight: 'none', viewTransitionName: 'none' });
  book.append(copy);
  const tall = innerHeight / box.height;
  const middle = (innerWidth - box.width * tall) / 2;
  return { book, copy, big: `translate(${middle - box.left}px, ${-box.top}px) scale(${tall})` };
}

const isSeen = (box) => box.width > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
const fade = (element, from, to, duration) => element.animate([{ opacity: from }, { opacity: to }], { duration, easing: 'ease-out', fill: 'both' });

// go = change the page
export function openBook(cover, paper, go) {
  if (now?.waits) return; // the second press of a double click
  const box = cover?.getBoundingClientRect();
  if (!box || !isSeen(box) || isStill()) return go();
  const { layer, veil } = start(paper);
  const { book, copy, big } = putBook(layer, cover, box, paper);
  const how = { duration: OPEN, easing: EASE, fill: 'both' };
  fade(veil, 0, 1, VEIL);
  copy.animate([{ transform: 'rotateY(0deg)', opacity: 1 }, { transform: 'rotateY(-20deg)', opacity: 1, offset: 0.35 }, { opacity: 1, offset: 0.6 }, { transform: 'rotateY(-112deg)', opacity: 0 }], { ...how, easing: 'linear' });
  const grown = book.animate([{ transform: 'none' }, { transform: big }], how).finished.catch(() => {});
  now.show = () => {
    if (now?.layer !== layer) return;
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
    const { book, copy, big } = putBook(layer, cover, box, paper);
    const how = { duration: CLOSE, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'both' };
    copy.animate([{ transform: 'rotateY(-100deg)', opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: 'rotateY(0deg)', opacity: 1, offset: 0.8 }, { transform: 'none', opacity: 1 }], { ...how, easing: 'linear' });
    book.animate([{ transform: big }, { transform: 'none' }], how);
  }
  veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: box ? CLOSE : 160, easing: 'ease-in-out', fill: 'both' }).finished.catch(() => {}).finally(() => isMine() && clear());
}
