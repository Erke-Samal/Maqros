// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what lies under a page that goes down: the page that was open before it. React throws its elements away when another page
// comes, here the last ones are kept as they were and shown again. nothing is copied or counted until then
import { isLoading } from './loading.js';

const FEW = 3;
const DRAWN = 700; // ms, the longest wait for the real page

// the left pages by their number in the history of the window
export function pageShelf(few = FEW) {
  const pages = new Map();
  return {
    leave: (node, about) => pages.set(about.idx, { node, ...about }),
    arrive(idx) {
      for (const one of pages.keys()) if (one >= idx || one < idx - few) pages.delete(one);
    },
    before: (idx) => pages.get(idx - 1),
  };
}

const pages = pageShelf();
const about = new WeakMap(); // an element of main → { idx, scroll, frame }
let main = null;
let around = null; // { before, after }, the side panel and the tabs that went away when a book was opened

const number = () => window.history.state?.idx ?? 0;
const isShown = (node) => node.style.display !== 'none'; // Suspense hides the former page this way
const isPlain = (frame) => /\bapp-plain\b/.test(frame);
const isAround = (node) => node.matches?.('.sidebar, .backdrop, .bottom-tabs, .top-bar, .side-open, .listen-bar');

// the page on the screen belongs to this place of the history
export function markPage() {
  if (!main) return;
  const idx = number();
  const frame = main.parentElement.className.replace(' menu-open', '');
  for (const node of main.children) if (isShown(node)) about.set(node, { scroll: 0, ...about.get(node), idx, frame });
  pages.arrive(idx);
}

export function watchPages(element) {
  main = element;
  const app = main.parentElement;
  const watcher = new MutationObserver((changes) => {
    const gone = [];
    for (const { target, removedNodes } of changes) {
      for (const node of removedNodes) {
        if (target === app) gone.push(node);
        // the reader has frames and canvases, they are empty outside of the page
        else if (about.has(node) && !isLoading(node) && !node.matches('.reader') && !node.querySelector('.reader')) pages.leave(node, about.get(node));
      }
    }
    const bars = gone.filter(isAround);
    if (bars.some((node) => node.matches('.sidebar'))) around = { before: bars.filter((node) => !node.matches('.listen-bar')), after: bars.filter((node) => node.matches('.listen-bar')) };
    markPage();
  });
  const onScroll = () => {
    for (const node of main.children) if (isShown(node) && about.has(node)) about.get(node).scroll = window.scrollY;
  };
  watcher.observe(main, { childList: true });
  watcher.observe(app, { childList: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  markPage();
  return () => {
    watcher.disconnect();
    window.removeEventListener('scroll', onScroll);
    main = null;
  };
}

// two groups of radio buttons with one name would switch each other off
export const quietRadios = (root) => root.querySelectorAll('input[type=radio]').forEach((one) => one.removeAttribute('name'));

const nextFrame = () => new Promise((done) => requestAnimationFrame(done));

async function realPage(scroll, former) {
  const end = performance.now() + DRAWN;
  const isHere = () => [...main?.children ?? []].some((node) => node !== former && isShown(node) && !isLoading(node)) && Math.abs(window.scrollY - scroll) < 2;
  while (!isHere() && performance.now() < end) await nextFrame();
  await nextFrame();
  // it has been on the screen all the time for the person, so it does not appear once more
  for (const one of main?.getAnimations({ subtree: true }) ?? []) if (Number.isFinite(one.effect?.getComputedTiming().endTime)) one.finish();
}

// shows the former page where the real one stands. take() = at once, hand() = when the real one is drawn
export function layUnder() {
  // the button of the phone has changed the history already, the page knows its own number
  const here = [...main?.children ?? []].find((node) => isShown(node) && about.has(node));
  const page = here && pages.before(about.get(here).idx);
  if (!page) return { take() {}, hand: async () => {} };
  const app = main.parentElement;
  const wasPlain = isPlain(page.frame);
  const whole = isPlain(app.className); // no side panel and no tabs now, they come with the page
  const layer = Object.assign(document.createElement('div'), { className: `under${whole ? ' under-whole' : ''}`, inert: true });
  layer.setAttribute('aria-hidden', 'true');
  const frame = Object.assign(document.createElement('div'), { className: page.frame });
  const place = main.cloneNode(false);
  place.inert = false;
  page.node.style.removeProperty('display');
  quietRadios(page.node);
  place.append(page.node);
  // the real bars stay on the screen, their copies only hold the place
  const copies = () => [...app.children].filter((node) => isAround(node) && !node.matches('.listen-bar')).map((node) => {
    const copy = node.cloneNode(true);
    copy.style.visibility = 'hidden';
    return copy;
  });
  if (!wasPlain) frame.append(...(whole ? around?.before ?? [] : copies()));
  frame.append(place);
  if (!wasPlain && whole) frame.append(...(around?.after ?? []));
  layer.append(frame);
  document.body.append(layer);
  if (page.scroll) layer.scrollTop = page.scroll; // the browser counts the whole window for this line, mostly for nothing
  const root = document.documentElement;
  root.classList.add(whole ? 'covered-whole' : 'covered');
  const take = () => {
    layer.remove();
    root.classList.remove('covered', 'covered-whole');
  };
  return { take, hand: () => realPage(page.scroll, here).then(take) };
}
