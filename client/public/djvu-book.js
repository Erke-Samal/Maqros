// SPDX-License-Identifier: AGPL-3.0-or-later
// DjVu for the reader. foliate-js can't open it, so here a .djvu becomes the same kind of "book" object
// that foliate-js makes from a pdf: a list of pages, every page is a small html with a picture and text over it
import { mustCarry, readFile, scriptUrl } from './worker-files.js';

const KEEP_PAGES = 12; // a drawn page is ~0.5 MB, a scan of 600 pages would fill the memory

// on Android: both scripts of the decoder in one, and its wasm
async function carryDecoder() {
  const [glue, script, wasm] = await Promise.all([
    readFile('/djvu/maqros_djvu.js', 'text'), readFile('/djvu/worker.js', 'text'), readFile('/djvu/maqros_djvu_bg.wasm', 'arrayBuffer'),
  ]);
  return { url: scriptUrl(glue + script.replace(/^import .*$/m, 'const init = __wbg_init;')), wasm };
}

// one decoder in its own thread, it answers questions in the order they came
function startWorker(url) {
  const worker = new Worker(url, { type: 'module' });
  const waiting = new Map();
  let id = 0;
  worker.onmessage = ({ data }) => {
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error === undefined) resolve(data.result);
    else reject(new Error(data.error));
  };
  // the decoder itself is broken or not loaded, no answers will come
  worker.onerror = () => {
    for (const { reject } of waiting.values()) reject(new Error('The DjVu decoder stopped'));
    waiting.clear();
  };
  return {
    ask: (job, value, transfer = []) => new Promise((resolve, reject) => {
      waiting.set(++id, { resolve, reject });
      worker.postMessage({ id, job, value }, transfer);
    }),
    stop: () => worker.terminate(),
  };
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const ruler = document.createElement('canvas').getContext('2d');

// invisible text exactly over the scanned words, so it can be selected and highlighted
function textSpan({ x, y, width, height, text }) {
  ruler.font = `${height}px sans-serif`;
  const stretch = width / (ruler.measureText(text).width || 1);
  return `<span style="left:${x}px;top:${y}px;font-size:${height}px;transform:scaleX(${stretch})">${escapeHtml(text)} </span>`;
}

function pageHtml(url, { width, height, words }) {
  return `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=${width}, height=${height}">
    <style>
      html, body { margin: 0; }
      img { display: block; width: ${width}px; height: ${height}px; }
      .textLayer span { position: absolute; white-space: pre; line-height: 1; font-family: sans-serif; color: transparent; transform-origin: 0 0; }
      .textLayer { position: absolute; top: 0; left: 0; width: ${width}px; height: ${height}px; }
    </style>
    <img src="${url}" alt=""><div class="textLayer">${words.map(textSpan).join('')}</div>`;
}

export async function makeDjVu(file) {
  // decoding is slow, in a worker the page doesn't freeze. two workers: two pages of a spread at the same time
  const { url, wasm } = mustCarry ? await carryDecoder() : { url: '/djvu/worker.js' };
  const workers = [startWorker(url), startWorker(url)];
  const stop = () => workers.forEach((w) => w.stop());
  const open = async (w) => {
    const bytes = await file.arrayBuffer();
    return w.ask('open', { bytes, wasm }, [bytes]);
  };
  const [{ count, contents }] = await Promise.all(workers.map(open)).catch((error) => {
    stop();
    throw error;
  });

  let preload;
  const pages = new Map(); // index -> promise of { image, src }
  const free = ({ image, src }) => [image, src].forEach((url) => URL.revokeObjectURL(url));

  async function draw(index) {
    const page = await workers[index % 2].ask('draw', index);
    const image = URL.createObjectURL(page.image);
    return { image, src: URL.createObjectURL(new Blob([pageHtml(image, page)], { type: 'text/html' })) };
  }

  function load(index) {
    const page = pages.get(index) ?? draw(index);
    pages.delete(index);
    pages.set(index, page); // newest at the end
    page.catch(() => pages.delete(index));
    if (pages.size > KEEP_PAGES) {
      const [oldest, old] = pages.entries().next().value;
      pages.delete(oldest);
      old.then(free, () => {});
    }
    return page;
  }

  const pageOf = (href) => ({ index: Number(href) });
  const tocItem = ({ label, page, children }) => ({ label, href: String(page ?? 0), subitems: children.length ? children.map(tocItem) : undefined });

  const book = {
    metadata: {},
    rendition: { layout: 'pre-paginated' },
    toc: contents.map(tocItem),
    sections: Array.from({ length: count }, (_, index) => ({
      id: index,
      size: 1000,
      load: async () => {
        // foliate-js asks for the right page only when the left one is ready, so I start it now. page 0 is alone
        const hasPair = book.rendition.spread !== 'none' && index % 2 === 1 && index + 1 < count;
        if (hasPair) load(index + 1);
        const { src } = await load(index);
        // the next two pages are decoded while you read this one. not at once: a worker does one page
        // at a time, and the second page of the open spread must not wait for them
        clearTimeout(preload);
        preload = setTimeout(() => {
          for (const next of [index + 1, index + 2]) if (next < count) load(next);
        }, 400);
        return src;
      },
    })),
    resolveHref: pageOf,
    splitTOCHref: (href) => [Number(href), null],
    getTOCFragment: (doc) => doc.documentElement,
    getCover: async () => (await fetch((await load(0)).image)).blob(),
    getPicture: async (index) => createImageBitmap(await (await fetch((await load(index)).image)).blob()),
    getPageText: (index) => workers[0].ask('text', index),
    destroy: () => {
      clearTimeout(preload);
      for (const page of pages.values()) page.then(free, () => {});
      stop();
    },
  };
  return book;
}
