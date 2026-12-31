// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a pdf as a book with flowing text. places are still pages of the pdf, so notes and progress are the same in both views
import * as CFI from './foliate-js/epubcfi.js';
import { lineBox } from './ocr.js';
import { bodySize, goesOn, joinRuns, pageBlocks } from './pdf-layout.js';
import { findQuote, letters } from './quote.js';
import { cfiFilter } from './translated.js';

const PART = 12; // pages in one part. a new part begins on a new page of the screen, so better where a chapter begins

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- what pdf.js knows about a page ----------

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

function placeOf(matrix, [x0, y0, x1, y1]) {
  const points = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

// a path with a sloping straight line and without curves. the sign of a root can be drawn like this
function isSloping([points] = []) {
  if (!points?.length) return false;
  let [x, y, slope] = [0, 0, false];
  for (let i = 0; i < points.length;) {
    const code = points[i];
    if (code === 4) { // the end of a shape
      i += 1;
      continue;
    }
    if (code > 1) return false; // a curve
    const [toX, toY] = [points[i + 1], points[i + 2]];
    if (code === 1 && Math.abs(toX - x) > 0.5 && Math.abs(toY - y) > 2) slope = true;
    [x, y, i] = [toX, toY, i + 3];
  }
  return slope;
}

function readGraphics({ fnArray, argsArray }, start, OPS) {
  const graphics = [];
  const saved = [];
  let matrix = start;
  for (const [i, code] of fnArray.entries()) {
    const args = argsArray[i];
    if (code === OPS.save) saved.push(matrix);
    else if (code === OPS.restore) matrix = saved.pop() ?? start;
    else if (code === OPS.transform) matrix = multiply(matrix, args);
    else if (code === OPS.paintFormXObjectBegin) {
      saved.push(matrix);
      if (args[0]) matrix = multiply(matrix, args[0]);
    } else if (code === OPS.paintFormXObjectEnd) matrix = saved.pop() ?? start;
    else if (code === OPS.constructPath && args[2] && args[0] !== OPS.endPath) graphics.push({ ...placeOf(matrix, args[2]), sloping: isSloping(args[1]) });
    else if ([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].includes(code)) {
      graphics.push({ ...placeOf(matrix, [0, 0, 1, 1]), photo: true });
    }
  }
  return graphics;
}

export async function readPage(page, OPS) {
  const { width, height, transform } = page.getViewport({ scale: 1 });
  const [{ items, styles }, operators] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
  const fonts = {};
  for (const [id, style] of Object.entries(styles)) {
    const font = page.commonObjs.has(id) ? page.commonObjs.get(id) : {};
    const name = font.name ?? '';
    fonts[id] = {
      name,
      bold: Boolean(font.bold || font.black) || /bold|black|heavy|CMBX|SFBX/i.test(name),
      italic: Boolean(font.italic) || /ital|obli|CMTI|CMMI|SFTI/i.test(name),
      mono: Boolean(font.isMonospace) || style.fontFamily === 'monospace' || /mono|courier|consol|CMTT|SFTT/i.test(name),
    };
  }
  const graphics = readGraphics(operators, transform, OPS);
  page.cleanup();
  return {
    width, height, graphics,
    items: items.flatMap((item) => {
      if (!item.str) return [];
      const [a, b, c, d, x, y] = multiply(transform, item.transform);
      if (Math.abs(b) > Math.abs(a) * 0.1) return []; // text on its side: a stamp on the edge of the page
      const size = Math.hypot(c, d);
      const font = fonts[item.fontName] ?? { name: '' };
      const text = item.str.normalize('NFKC').replace(/^ (?=\p{M})/u, '');
      const x1 = x + item.width;
      const word = text.trimEnd();
      if (!word || word === text) return [{ text, x0: x, x1, y, size, font }];
      // the space after a word is not a part of its width
      const end = x1 - (text.length - word.length) * Math.min(item.width / text.length, size * 0.45);
      return [{ text: word, x0: x, x1: end, y, size, font }, { text: ' ', x0: end, x1, y, size, font }];
    }),
  };
}

// ---------- a scan ----------

const LOW = /[gjpqyQрудцщфңқғһөәұү,;()[\]{}]/; // letters and signs that go under the line
const HIGH = /[\p{Lu}\d(){}[\]bdfhklitбёйіһ!?%]/u; // and the ones higher than "a"
const middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];

// recognized words as the letters of a pdf. a scan is often a bit crooked and a line looks higher than it is,
// so the size comes from single words. lines that are almost like the others are the same
export function wordItems(lines, { width, height }) {
  const known = lines.map((line) => {
    const words = line.filter(([, , , , text]) => /\p{L}{2}/u.test(text)).map(([, , , high, text]) => high / (0.5 + (HIGH.test(text) ? 0.22 : 0) + (LOW.test(text) ? 0.21 : 0)));
    return { size: words.length ? middle(words) / 10000 * height : 0, count: words.length };
  });
  const usual = middle(known.flatMap(({ size, count }) => Array(count).fill(size))) || height / 60;
  const font = { name: '' };
  return lines.flatMap((line, i) => {
    const size = !known[i].size || Math.abs(known[i].size / usual - 1) < 0.25 ? usual : known[i].size;
    const { top, bottom } = lineBox(line);
    const y = (top + bottom) / 20000 * height + size * 0.27; // the line goes through the middle of small letters
    return line.flatMap(([x, , wide, , text], n) => {
      const [x0, x1] = [x, x + wide].map((value) => value / 10000 * width);
      const item = { text, x0, x1, y, size, font };
      const next = line[n + 1];
      return next ? [item, { ...item, text: ' ', x0: x1, x1: Math.max(x1, next[0] / 10000 * width) }] : [item];
    });
  });
}

// ---------- html ----------

const em = (value) => `${Math.round(value * 1000) / 1000}em`;

function image({ cut, em: size, down, photo }, page) {
  const place = [page, cut.x, cut.y, cut.width, cut.height].map((n) => Math.round(n * 100) / 100).join(' ');
  const style = `width:${em(cut.width / size)}${down === undefined ? '' : `;vertical-align:${em(-down)}`}`;
  // an empty picture of the same size keeps the place, so the text doesn't jump later
  const empty = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${Math.ceil(cut.width)}' height='${Math.ceil(cut.height)}'/%3E`;
  return `<img class="${photo ? 'cut' : 'cut cut-ink'}" data-cut="${place}" src="${empty}" style="${style};aspect-ratio:${em(cut.width / cut.height).slice(0, -2)}" alt="">`;
}

function runsHtml(runs, plain) {
  let html = '';
  let marked = false;
  for (const run of runs) {
    if (run.cut) {
      html += image(run, run.page);
      continue;
    }
    if (!run.text) continue;
    let text = escape(run.text);
    // the first word of a page has its number
    if (run.page !== undefined && run.starts && !marked) {
      text = `<span data-page="${run.page}">${text}</span>`;
      marked = true;
    }
    if (run.sup) text = `<sup>${text}</sup>`;
    if (run.sub) text = `<sub>${text}</sub>`;
    if (run.italic && !plain) text = `<i>${text}</i>`;
    if (run.bold && !plain) text = `<b>${text}</b>`;
    html += text;
  }
  return html.replace(/<\/(i|b)>(\s*)<\1>/g, '$2').trim();
}

function blockHtml(block) {
  if (block.type === 'cut') return `<figure${block.starts ? ` data-page="${block.page}"` : ''}>${image(block, block.page)}</figure>`;
  if (block.type === 'code') return `<pre>${runsHtml(block.runs, true)}</pre>`;
  if (block.type === 'title') {
    const level = block.size > 1.6 ? 1 : block.size > 1.25 ? 2 : 3;
    return `<h${level}${block.centered ? ' class="center"' : ''}>${runsHtml(block.runs, true)}</h${level}>`;
  }
  const kind = [block.centered && 'center', block.type === 'small' && 'small', block.first && 'first', block.item && 'item'].filter(Boolean).join(' ');
  return `<p${kind ? ` class="${kind}"` : ''}>${runsHtml(block.runs)}</p>`;
}

const CSS = `
  p { margin: 0 0 0.7em; }
  p.center, h1.center, h2.center, h3.center, figure { text-align: center; }
  p.small { font-size: 0.85em; }
  p.item { padding-left: 1.2em; text-indent: -1.2em; }
  h1, h2, h3 { line-height: 1.25; margin: 1.3em 0 0.6em; break-after: avoid; }
  h1 { font-size: 1.6em; } h2 { font-size: 1.3em; } h3 { font-size: 1.1em; }
  figure { margin: 0.9em 0; break-inside: avoid; }
  img.cut { max-width: 100%; height: auto; }
  sup, sub { line-height: 0; font-size: 0.72em; }
`;

// pages = [{ page, blocks }] -> one text without the borders of pages
function joinPages(pages, keepHyphen) {
  const all = [];
  let last = null; // the last paragraph of the text, notes at the bottom of a page are not it
  for (const { page, blocks } of pages) {
    let first = true;
    for (const block of blocks) {
      const starts = first;
      if (block.runs) {
        block.runs = block.runs.map((run) => ({ ...run, page }));
        const run = starts && block.runs.find(({ text }) => text?.trim());
        if (run) run.starts = true;
        else if (starts) block.runs.unshift({ text: '\u200B', page, starts: true }); // it begins with a formula
      }
      if (first && goesOn(last, block)) {
        last.runs = joinRuns(last.runs, block.runs, keepHyphen);
        last.short = block.short;
      } else {
        all.push({ ...block, page, starts });
        if (block.type !== 'small') last = all.at(-1);
      }
      first = false;
    }
  }
  return all;
}

// ---------- the book ----------

const cfiOf = (page, at) => `epubcfi(/6/${(page + 1) * 2}${at ? `!/4:${at}` : ''})`;

// a place in the text: { page, at }, at = how many letters after the beginning of the page
function readCfi(cfi) {
  const [, step, at] = cfi.match(/^epubcfi\(\/6\/(\d+)(?:!\/4:(\d+))?/) ?? [];
  return step && { page: step / 2 - 1, at: Number(at ?? 0) };
}

const markOf = (doc, page) => {
  const marks = [...doc.querySelectorAll('[data-page]')];
  return marks.findLast((mark) => Number(mark.dataset.page) <= page) ?? marks[0];
};

// all letters after a mark: { text, places }
function lettersAfter(doc, mark, limit = Infinity) {
  const walker = doc.createTreeWalker(doc.body, 4 /* text nodes */);
  const places = [];
  let text = '';
  for (let node = walker.nextNode(); node && text.length < limit; node = walker.nextNode()) {
    if (mark && !mark.contains(node) && !(mark.compareDocumentPosition(node) & 4 /* after it */)) continue;
    for (let i = 0; i < node.data.length; i++) {
      for (const letter of letters(node.data[i])) {
        text += letter;
        places.push([node, i]);
      }
    }
  }
  return { text, places };
}

function rangeOf(doc, places, from, to) {
  const range = doc.createRange();
  range.setStart(...places[from]);
  const [node, offset] = places[Math.min(to, places.length) - 1];
  range.setEnd(node, offset + 1);
  return range;
}

// is there text from the beginning of a range to a mark?
function textBetween(range, mark) {
  const between = range.cloneRange();
  between.setEndBefore(mark);
  return letters(between.toString()) !== '';
}

// a place without letters: nothing is drawn there, but the reader can go to it
function emptyRange(doc, mark) {
  const range = doc.createRange();
  if (mark) range.setStartBefore(mark);
  range.collapse(true);
  return range;
}

const hasText = ({ items }) => items.reduce((sum, { text }) => sum + letters(text).length, 0) > 40;

// pdf = a document of pdf.js that knows the names of its fonts, book = the same pdf from foliate-js
// null = a scan without text, there is nothing to show
export async function makeTextBook(book, pdf, OPS) {
  const total = pdf.numPages;
  // pages where chapters begin
  const starts = new Set();
  for (const item of book.toc ?? []) starts.add((await book.resolveHref(item.href).catch(() => null))?.index);
  const parts = []; // [from, to)
  for (let page = 0; page < total; page++) {
    const part = parts.at(-1);
    if (!part || (starts.has(page) && page > part[0]) || page - part[0] >= PART) parts.push([page, page + 1]);
    else part[1] = page + 1;
  }
  const partOf = (page) => Math.max(0, parts.findIndex(([, to]) => page < to));

  const pages = new Map();
  const widths = [];
  const getPage = (index) => {
    if (!pages.has(index)) {
      const reading = pdf.getPage(index + 1).then((page) => {
        const lines = book.words?.get(index)?.lines;
        if (!lines?.length) return readPage(page, OPS);
        const { width, height } = page.getViewport({ scale: 1 });
        return { width, height, graphics: [], items: wordItems(lines, { width, height }) };
      });
      pages.set(index, reading.catch(() => ({ width: 600, height: 800, items: [], graphics: [] })).then((page) => {
        widths[index] = page.width;
        return page;
      }));
    }
    return pages.get(index);
  };

  let some = [];
  for (const places of [[0.3, 0.5, 0.7], [0, 0.1, 0.9]]) {
    if (!some.some(hasText)) some = await Promise.all(places.map((part) => getPage(Math.floor(total * part))));
  }
  if (!some.some(hasText)) return null;

  async function writePart(index) {
    const [from, to] = parts[index];
    const edge = [Math.max(0, from - 2), Math.min(total, to + 2)];
    const list = await Promise.all(Array.from({ length: edge[1] - edge[0] }, (_, i) => getPage(edge[0] + i)));
    const at = (page) => list[page - edge[0]];
    const body = bodySize(list);
    const text = list.flatMap((page) => page.items.map((item) => item.text)).join(' ').toLowerCase();
    const keepHyphen = (word) => text.includes(word.toLowerCase());
    const blocksOf = (page) => pageBlocks(at(page), {
      body, keepHyphen,
      near: [-2, -1, 1, 2].filter((d) => at(page + d)).map((d) => ({ page: at(page + d), distance: d })),
    });
    const ready = [];
    for (let page = from; page < to; page++) ready.push({ page, blocks: blocksOf(page) });
    // a paragraph on the border of two parts stays whole in the first one
    const isWhole = (page) => page === 0 || page === total || starts.has(page);
    const lastText = (blocks) => blocks.findLast((block) => block.type !== 'small');
    if (!isWhole(from) && goesOn(lastText(blocksOf(from - 1)), ready[0].blocks[0])) ready[0].blocks.shift();
    if (!isWhole(to)) {
      const [next] = blocksOf(to);
      const last = lastText(ready.at(-1).blocks);
      if (goesOn(last, next)) last.runs = joinRuns(last.runs, next.runs, keepHyphen);
    }
    for (let page = from; page < to - 2; page++) pages.delete(page); // the last two are needed for the next part
    const html = joinPages(ready, keepHyphen).map(blockHtml).join('\n');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body data-first="${from}">${html || `<p data-page="${from}">\u00A0</p>`}</body></html>`;
  }

  const urls = [];
  const toUrl = (blob) => {
    urls.push(URL.createObjectURL(blob));
    return urls.at(-1);
  };
  const loaded = new Map();
  const load = (index) => {
    if (!loaded.has(index)) {
      const url = writePart(index).then((html) => toUrl(new Blob([html], { type: 'text/html' })));
      loaded.set(index, url);
      url.catch(() => loaded.delete(index)); // the next try reads it again
    }
    return loaded.get(index);
  };

  // where a page, a letter on it or a quote is now
  const resolvePage = ({ page, at = 0, quote }) => ({
    index: partOf(page),
    page,
    anchor: (doc) => {
      const mark = markOf(doc, page);
      if (!quote && !at) return mark ?? doc.body;
      const { text, places } = lettersAfter(doc, mark, quote ? 15_000 : at + 1);
      if (!places.length) return emptyRange(doc, mark);
      if (!quote) return rangeOf(doc, places, Math.min(at, places.length - 1), at + 1);
      const found = findQuote(text, quote, at);
      return found ? rangeOf(doc, places, ...found) : emptyRange(doc, mark);
    },
  });

  const pictures = new Map(); // place in the pdf -> url
  let seenDrawn = Promise.resolve(); // the pictures of the page on the screen

  return {
    ...book,
    rendition: {},
    cropBox: undefined,
    pageCount: total,
    sample: some.flatMap(({ items }) => items.map(({ text }) => text)).join(' '), // to find out the language
    sections: parts.map(([from, to], index) => ({
      id: index,
      cfi: `epubcfi(/8/${(index + 1) * 2})`, // /6/ are the pages of the pdf
      size: (to - from) * 1500,
      load: async () => {
        const url = await load(index);
        if (index + 1 < parts.length) setTimeout(() => seenDrawn.then(() => load(index + 1)).catch(() => {}), 1200); // the next part is ready before it is needed, but it must not slow this one
        return url;
      },
    })),
    // quote:{ page, at, quote } is my own link to words on a page
    resolveHref: (href) => {
      if (href.startsWith('quote:')) return resolvePage(JSON.parse(href.slice(6)));
      return book.resolveHref(href).then((place) => place && resolvePage({ page: place.index }));
    },
    splitTOCHref: async (href) => {
      const [page] = await book.splitTOCHref(href);
      return [page === null ? null : partOf(page), page];
    },
    getTOCFragment: (doc, page) => doc.querySelector(`[data-page="${page}"]`),
    resolveCFI: (cfi) => {
      const place = readCfi(cfi);
      if (place) return resolvePage(place);
      const parts = CFI.parse(cfi);
      const index = CFI.fake.toIndex((parts.parent ?? parts).shift());
      return { index, anchor: (doc) => CFI.toRange(doc, parts, cfiFilter(doc)) };
    },
    quoteHref: (cfi, quote) => `quote:${JSON.stringify({ ...readCfi(cfi), quote })}`,

    // where a range is in the pdf: { page, last, cfi }. last = the last page that begins inside the range
    placeOf: (range) => {
      const doc = range.startContainer.ownerDocument;
      const marks = [...doc.querySelectorAll('[data-page]')];
      const pageOf = (mark) => Number(mark?.dataset.page ?? doc.body.dataset.first);
      const inside = marks.find((element) => range.comparePoint(element, 0) === 0);
      const before = marks.findLast((element) => range.comparePoint(element, 0) < 0);
      const mark = inside && !textBetween(range, inside) ? inside : before; // the range can begin just before a page
      const page = pageOf(mark ?? marks[0]);
      let at = 0;
      if (mark) {
        const between = doc.createRange();
        between.setStartBefore(mark);
        between.setEnd(range.startContainer, range.startOffset);
        at = letters(between.toString()).length;
      }
      const last = marks.findLast((element) => range.comparePoint(element, 0) === 0);
      return { page, last: Math.max(page, last ? pageOf(last) : page), cfi: cfiOf(page, at) };
    },

    // the pictures of formulas and drawings are cut out of the pages. what the reader sees comes first
    fillPictures: async (doc) => {
      const byPage = Map.groupBy(doc.querySelectorAll('img[data-cut]'), (img) => Number(img.dataset.cut.split(' ')[0]));
      const farFromScreen = (images) => {
        const frame = doc.defaultView.frameElement.getBoundingClientRect();
        return Math.min(...images.map((img) => {
          const box = img.getBoundingClientRect();
          return Math.abs(frame.left + box.left + box.width / 2 - innerWidth / 2) + Math.abs(frame.top + box.top + box.height / 2 - innerHeight / 2);
        }));
      };
      let drawn;
      seenDrawn = new Promise((resolve) => { drawn = resolve; });
      try {
        await new Promise((resolve) => setTimeout(resolve, 60)); // the book goes to its place right after a part is loaded
        while (byPage.size) {
          if (!doc.defaultView) return; // this part is closed
          // asked again for every page: the reader can turn pages meanwhile
          const far = new Map([...byPage].map(([page, images]) => [page, farFromScreen(images)]));
          const index = [...byPage.keys()].reduce((best, page) => (far.get(page) < far.get(best) ? page : best));
          const images = byPage.get(index);
          byPage.delete(index);
          const width = widths[index];
          const scale = Math.min(1.6 * Math.max(1.5, doc.defaultView.devicePixelRatio), 3, 3000 / width);
          const picture = images.some((img) => !pictures.has(img.dataset.cut)) && await book.getPicture(index, width * scale);
          await Promise.all(images.map(async (img) => { // all at once: the browser waits for a quiet moment before every toBlob
            const { cut } = img.dataset;
            if (!pictures.has(cut)) {
              const [, x, y, w, h] = cut.split(' ').map((n) => n * scale);
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(w));
              canvas.height = Math.max(1, Math.round(h));
              const context = canvas.getContext('2d');
              context.fillStyle = '#fff';
              context.fillRect(0, 0, canvas.width, canvas.height);
              context.drawImage(picture, x, y, w, h, 0, 0, canvas.width, canvas.height);
              const blob = await new Promise((resolve) => canvas.toBlob(resolve));
              if (!blob) return;
              pictures.set(cut, toUrl(blob));
            }
            img.src = pictures.get(cut);
          }));
          if (picture) picture.width = 0; // gives the memory back at once
          drawn();
        }
      } finally {
        drawn();
      }
    },
    destroy: () => {
      for (const url of urls) URL.revokeObjectURL(url);
      pdf.loadingTask.destroy();
      book.destroy();
    },
  };
}
