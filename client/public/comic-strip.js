// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// pages of a comic or a pdf one under another, like a webtoon wants it. the same methods as <foliate-fxl> has, but it scrolls.
// only the pages near the screen are real, the others are empty boxes. nobody knows the height of a page before it is
// loaded, so when a page above the screen gets its height, the scroll moves too and the reader sees no jump
import { safePage } from './safe-page.js';

const BEFORE = 1.5; // screens that are kept ready
const AFTER = 2.5;
const PAUSE = 250; // ms, the place is told not more often while the strip moves
const USUAL = 1.5; // height of a page for its width, until the first one is here

// the page at the height y and which part of it is above. tops = where every page begins
export function placeAt(tops, heights, y) {
  let low = 0;
  let high = tops.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (tops[middle] <= y) low = middle;
    else high = middle - 1;
  }
  const fraction = heights[low] ? Math.min(1, Math.max(0, (y - tops[low]) / heights[low])) : 0;
  return { index: low, fraction };
}

const SHARPEST = 3000; // px, a wider picture of a pdf page only takes memory
const WHOLE = [0, 0, 1, 1];

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

class ComicStrip extends HTMLElement {
  static observedAttributes = ['zoom'];
  isStrip = true;
  #root = this.attachShadow({ mode: 'closed' });
  #column = document.createElement('div');
  #observer = new ResizeObserver(() => this.#layout());
  #pages = []; // { section, box, size: { width, height }, cut: the part that is shown, frame, loading, draw, drawn: width of the picture }
  #crop = null; // index -> promise of [left, top, right, bottom], parts of the page
  #tops = [];
  #heights = [];
  #width = 0; // of the column
  #usual = USUAL;
  #natural = 0; // width of the first picture, 100% of the zoom
  #zoom = 'fit-page';
  #anchor = null; // { index, fraction } at the upper edge of the screen
  #mine = -1; // the scroll that was set here and not by the reader
  #asked = 0; // number of the last goTo
  #wanted = -1; // the page of this goTo, it is kept although the screen is not there yet
  #timer;
  #drawing;
  #busy = false;
  #closed = false;

  constructor() {
    super();
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { display: block; width: 100%; height: 100%; overflow: auto; overflow-anchor: none; }
      .column { margin-inline: auto; }
      .page { position: relative; overflow: hidden; }
      iframe { position: absolute; top: 0; left: 0; border: 0; overflow: hidden; transform-origin: 0 0; }
    `);
    this.#root.adoptedStyleSheets = [sheet];
    this.#column.className = 'column';
    this.#column.dir = 'ltr';
    this.#root.append(this.#column);
    this.addEventListener('scroll', () => this.#onScroll(), { passive: true });
  }

  attributeChangedCallback(name, _, value) {
    this.#zoom = value.startsWith('fit-') ? value : Number.parseFloat(value) || 'fit-page';
    this.#layout();
  }

  open(book) {
    this.book = book;
    this.#pages = book.sections.map((section) => {
      const box = document.createElement('div');
      box.className = 'page';
      return { section, box };
    });
    this.#column.append(...this.#pages.map(({ box }) => box));
    this.#observer.observe(this);
  }

  get crop() {
    return this.#crop;
  }

  set crop(crop) {
    if (crop === this.#crop) return;
    this.#crop = crop;
    Promise.all(this.#pages.map(async (page, index) => {
      if (!page.size) return;
      const cut = page.frame ? await this.#cutOf(index) : WHOLE; // the far ones are cut when they come back
      if (crop === this.#crop) page.cut = cut;
    })).then(() => crop === this.#crop && this.#layout());
  }

  async #cutOf(index) {
    return (await this.#crop?.(index).catch(() => null)) ?? WHOLE;
  }

  // 1 = a picture has its own size
  get zoomNow() {
    return this.#natural ? this.#width / this.#natural : 1;
  }

  get index() {
    return this.#place().index;
  }

  // the whole page: a column that is comfortable for the eyes, on a phone it is as wide as the screen
  #columnWidth() {
    if (typeof this.#zoom === 'number' && this.#natural) return Math.max(40, Math.round(this.#natural * this.#zoom));
    return Math.max(40, Math.floor(this.#zoom === 'fit-width' ? this.clientWidth : Math.min(this.clientWidth, this.clientHeight * 0.8)));
  }

  #layout() {
    if (!this.#pages.length || !this.clientWidth) return;
    this.#look();
    this.#width = this.#columnWidth();
    this.#column.style.width = `${this.#width}px`;
    let top = 0;
    this.#pages.forEach((page, index) => {
      const [left, up, right, down] = page.cut ?? WHOLE;
      const shape = page.size ? (page.size.height * (down - up)) / (page.size.width * (right - left)) : this.#usual;
      const height = Math.max(1, Math.round(this.#width * shape));
      this.#tops[index] = top;
      if (this.#heights[index] !== height) page.box.style.height = `${height}px`;
      this.#heights[index] = height;
      top += height;
      if (!page.frame || !page.size) return;
      // whole pixels, otherwise a thin line is seen between two pages
      const [wide, high] = [this.#width / (right - left), height / (down - up)];
      const own = page.draw && page.drawn ? page.drawn / page.size.width : 1; // a pdf draws its page in the size that is needed
      Object.assign(page.frame.style, {
        width: `${page.size.width * own}px`,
        height: `${page.size.height * own}px`,
        transform: `translate(${-left * wide}px, ${-up * high}px) scale(${wide / page.size.width / own}, ${high / page.size.height / own})`,
      });
      if (page.draw && Math.abs(this.#sharp(page) - (page.asked ?? 0)) > 0.5) this.#drawSoon();
    });
    this.#toAnchor();
    if (this.#anchor) this.#fill();
  }

  // while two fingers change the size, the old picture is stretched
  #drawSoon() {
    clearTimeout(this.#drawing);
    this.#drawing = setTimeout(() => this.#pages.forEach((page) => page.draw && page.frame && this.#draw(page)), 150);
  }

  #sharp({ cut: [left, , right] = WHOLE }) {
    return Math.min(this.#width / (right - left), SHARPEST / devicePixelRatio);
  }

  async #draw(page) {
    const width = this.#sharp(page);
    if (Math.abs(width - (page.asked ?? 0)) <= 0.5) return;
    page.asked = width;
    const { frame } = page;
    await page.draw({ doc: frame.contentDocument, scale: width / page.size.width });
    if (page.frame !== frame || page.asked !== width) return;
    page.drawn = width;
    this.#layout();
  }

  // the strip moved, where is it now
  #look() {
    if (!this.#anchor || Math.abs(this.scrollTop - this.#mine) < 1) return false;
    this.#mine = -1;
    this.#anchor = placeAt(this.#tops, this.#heights, this.scrollTop);
    return true;
  }

  #toAnchor() {
    if (!this.#anchor) return;
    const { index, fraction } = this.#anchor;
    const top = Math.round(this.#tops[index] + fraction * this.#heights[index]);
    if (Math.abs(top - this.scrollTop) >= 1) this.scrollTop = top;
    this.#mine = this.scrollTop; // the end of the strip can be nearer
  }

  #onScroll() {
    if (this.#closed || !this.#look()) return;
    this.#fill();
    this.#tellSoon();
  }

  #tellSoon() {
    this.#timer ??= setTimeout(() => this.#tell('scroll'), PAUSE);
  }

  // the last page can be shorter than the screen, then it never comes to the upper edge
  #place() {
    if (!this.#anchor) return { index: 0, fraction: 0 };
    const isEnd = this.scrollTop > 0 && this.scrollHeight - this.clientHeight - this.scrollTop < 2;
    const last = this.#pages.length - 1;
    if (this.#mine >= 0 || !isEnd || this.#anchor.index === last) return this.#anchor;
    return { index: last, fraction: 0 };
  }

  #tell(reason) {
    if (this.#closed || !this.#anchor) return;
    clearTimeout(this.#timer);
    this.#timer = null;
    const { index, fraction } = this.#place();
    const size = Math.min(1 - fraction, this.clientHeight / this.#heights[index]);
    this.dispatchEvent(new CustomEvent('relocate', { detail: { reason, range: null, index, fraction, size, part: fraction } }));
  }

  // loads what is near the screen, one page at a time and the nearest first, and lets the far ones go
  async #fill() {
    const screen = this.clientHeight;
    const distance = (index) => {
      const above = this.scrollTop - this.#tops[index] - this.#heights[index];
      const below = this.#tops[index] - this.scrollTop - screen;
      return Math.max(above / BEFORE, below / AFTER, 0); // 0 = on the screen, up to one screen = near
    };
    this.#pages.forEach((page, index) => page.frame && index !== this.#wanted && distance(index) > screen * 1.5 && this.#drop(page));
    if (this.#busy) return;
    this.#busy = true;
    try {
      while (!this.#closed) {
        const near = this.#pages.map((page, index) => index).filter((index) => !this.#pages[index].loading && distance(index) <= screen);
        if (!near.length) return;
        await this.#load(near.sort((a, b) => distance(a) - distance(b) || a - b)[0]);
      }
    } finally {
      this.#busy = false;
    }
  }

  #load(index) {
    const page = this.#pages[index];
    // a page that can't be read is an empty place, the others must be readable
    page.loading ??= this.#show(page, index).catch((err) => console.error(err));
    return page.loading;
  }

  async #show(page, index) {
    const src = await page.section.load();
    if (this.#closed) return;
    const safe = await safePage(typeof src === 'string' ? src : src.src);
    if (this.#closed) return safe.free();
    const frame = document.createElement('iframe');
    // the same as in fixed-layout.js
    frame.setAttribute('sandbox', 'allow-same-origin allow-scripts');
    frame.setAttribute('scrolling', 'no');
    frame.setAttribute('part', 'filter');
    page.frame = frame;
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
    frame.src = safe.url;
    page.box.append(frame);
    await Promise.race([loaded, new Promise((resolve) => { page.leave = resolve; })]); // a frame that is taken away never loads
    safe.free();
    const doc = frame.contentDocument;
    if (this.#closed || page.frame !== frame || !doc) return;
    const size = sizeOf(doc, this.book.rendition?.viewport);
    if (size) {
      if (!this.#natural) {
        this.#natural = size.width;
        this.#usual = size.height / size.width;
      }
      const cut = await this.#cutOf(index);
      if (this.#closed || page.frame !== frame) return;
      Object.assign(page, { size, cut, draw: src.onZoom, asked: null, drawn: null });
      if (page.draw) {
        this.#width ||= this.#columnWidth();
        await this.#draw(page).catch((err) => console.error(err));
        if (this.#closed || page.frame !== frame) return;
      }
    }
    this.#layout();
    this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }));
  }

  #drop(page) {
    page.leave?.();
    page.frame.remove();
    page.frame = null;
    page.loading = null;
    page.draw = null;
    page.section.unload?.();
  }

  async goTo(target) {
    const { index, anchor } = (await target) ?? {};
    if (!this.#pages[index]) return;
    const asked = ++this.#asked;
    this.#wanted = index;
    await this.#load(index);
    if (asked !== this.#asked || this.#closed) return;
    this.#anchor = { index, fraction: typeof anchor === 'number' ? Math.min(1, Math.max(0, anchor)) : 0 };
    this.#toAnchor();
    this.#wanted = -1;
    this.#fill();
    this.#tell('navigation');
  }

  select(target) {
    return this.goTo(target);
  }

  // one screen, a few lines stay so that the eyes find the place. the pages on the way must have their heights first
  async #move(direction) {
    if (!this.#anchor) return this.goTo({ index: 0 });
    const asked = ++this.#asked;
    const step = this.clientHeight * 0.85;
    const [from, to] = direction > 0 ? [this.scrollTop, this.scrollTop + step + this.clientHeight] : [this.scrollTop - step, this.scrollTop];
    for (let index = placeAt(this.#tops, this.#heights, Math.max(0, from)).index; index < this.#pages.length && this.#tops[index] < to; index++) await this.#load(index);
    if (asked !== this.#asked || this.#closed) return;
    const top = Math.max(0, Math.min(this.scrollHeight - this.clientHeight, this.scrollTop + direction * step));
    if (Math.abs(top - this.scrollTop) < 2) return;
    this.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    for (let still = 0, last = -1, frames = 0; still < 3 && frames < 90 && asked === this.#asked; frames++) {
      await nextFrame();
      still = this.scrollTop === last ? still + 1 : 0;
      last = this.scrollTop;
    }
    if (asked === this.#asked) this.#tell('page');
  }

  next() {
    return this.#move(1);
  }

  prev() {
    return this.#move(-1);
  }

  getContents() {
    return this.#pages.flatMap(({ frame, size }, index) => (frame && size ? [{ doc: frame.contentDocument, index }] : []));
  }

  destroy() {
    this.#closed = true;
    clearTimeout(this.#timer);
    clearTimeout(this.#drawing);
    this.#observer.disconnect();
    for (const page of this.#pages) if (page.frame) this.#drop(page);
  }
}

// a page of an epub says its size itself, a comic is only a picture
function sizeOf(doc, usual) {
  const image = doc.querySelector('img');
  const said = Object.fromEntries((doc.querySelector('meta[name="viewport"]')?.content ?? '').split(/[,;\s]+/).map((part) => part.split('=')));
  const box = doc.documentElement.getAttribute('viewBox')?.trim().split(/[\s,]+/) ?? [];
  const pairs = [[said.width, said.height], [box[2], box[3]], [usual?.width, usual?.height], [image?.naturalWidth, image?.naturalHeight]];
  const [width, height] = pairs.map((pair) => pair.map(Number.parseFloat)).find((pair) => pair.every((side) => side > 0)) ?? [];
  return width ? { width, height } : null;
}

customElements.define('comic-strip', ComicStrip);
