// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// how a page is turned. sliding pages are moved by the engines themselves, they follow the finger. for everything else the
// browser takes a picture of the old page and of the new one (a view transition), and turns.css moves the pictures. so it is the
// same for text, pdf and comics. kinds: slide, leaf = around its edge like paper, over = the old one goes off the new one, fade, none
import { isStill } from '../utils/moves.js';

const TIMES = { slide: 300, leaf: 520, over: 340, fade: 220 }; // ms
export const PACES = { calm: 1.5, usual: 1, quick: 0.6 };
const OFTEN = 260; // ms, a key that is held down turns the pages without pictures

export const timeOf = (kind, pace) => Math.round((TIMES[kind] ?? 0) * (PACES[pace] ?? 1));
// the engines can only slide to a side, and only there a page follows the finger
export const isLive = ({ pages, way }) => pages === 'slide' && way !== 'up';
// where the old page goes, as the reader sees it. direction = 1 forward, -1 back
export const wayOf = (way, direction, rtl) => (way === 'up' ? (direction > 0 ? 'up' : 'down') : (direction > 0) !== Boolean(rtl) ? 'left' : 'right');

const NAMES = ['data-turning', 'data-turn-way', 'data-turn-back'];
let now = null; // the turn on the screen
let last = -Infinity;

// is a picture needed? a turn that the engine shows itself is only its change
export const isPictured = ({ pages, way }) => pages !== 'none' && !isLive({ pages, way }) && Boolean(document.startViewTransition) && !isStill() && !document.hidden;

// host = the element with the page, change = turns it at once and gives a promise
export async function turnWith({ host, habits, direction, rtl, change }) {
  now?.skipTransition();
  const often = performance.now() - last < OFTEN;
  last = performance.now();
  if (often) return change();
  const root = document.documentElement;
  const time = timeOf(habits.pages, habits.turnPace);
  root.setAttribute('data-turning', habits.pages);
  root.setAttribute('data-turn-way', wayOf(habits.way, direction, rtl));
  root.toggleAttribute('data-turn-back', direction < 0);
  root.style.setProperty('--turn-time', `${time}ms`);
  // a page without its own colour would let the other one be seen through
  root.style.setProperty('--turn-paper', getComputedStyle(host.closest('.reader') ?? host).backgroundColor);
  host.style.viewTransitionName = 'page';
  let changed;
  const turn = now = document.startViewTransition(() => (changed = change()));
  turn.ready.catch(() => {}); // it was skipped, or the window is hidden: the page is turned anyway
  turn.finished.catch(() => {}).finally(() => {
    if (now !== turn) return;
    now = null;
    host.style.viewTransitionName = '';
    for (const name of NAMES) root.removeAttribute(name);
    for (const name of ['--turn-time', '--turn-paper']) root.style.removeProperty(name);
  });
  await turn.updateCallbackDone;
  return changed;
}
