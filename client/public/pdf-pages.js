// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// PDFium draws pages of a pdf two or three times faster than pdf.js, and the next pages before you ask for them.
// it needs the whole file and a moment to start, so the first page is still from pdf.js. so are the pages that
// PDFium can't draw here (see hasFonts in pdfium/worker.js), and all of them if it does not start at all
import { mustCarry, readFile, scriptUrl, startWorker } from './worker-files.js';

const BIGGEST = 150 * 1024 * 1024; // the file is in the memory
const PIECE = 4 * 1024 * 1024;
const LOOK_AGAIN = 100; // ms
const AHEAD_AFTER = 60;
const AHEAD = 2;

async function readWhole(file, isStopped) {
  if (file instanceof Blob) return file;
  if (file.whole) return file.whole; // it comes from the server anyway
  const parts = [];
  for (let from = 0; from < file.size && !isStopped(); from += PIECE) {
    parts.push(await file.slice(from, Math.min(from + PIECE, file.size)).arrayBuffer());
  }
  return new Blob(parts);
}

// on Android a worker can't ask for the second script, so both are in one
async function workerUrl() {
  if (!mustCarry) return '/pdfium/worker.js';
  const [script, pdfium] = await Promise.all([readFile('/pdfium/worker.js', 'text'), readFile('/pdfium/pdfium.js', 'text')]);
  return scriptUrl(script.replace(/^importScripts.*$/m, () => pdfium));
}

// gives draw(index, { scale, width, height }, doc) -> promise of ImageData, or null when pdf.js has to do it
export function pdfPages(file, count) {
  let workers = [];
  let idle = [];
  let queue = [];
  let started = false;
  let ready = false; // until then pdf.js draws, nobody waits for the start
  let stopped = false;
  let ahead = new Map(); // number of a page -> { scale, picture }
  let shown = []; // the pages that were drawn for the open spread
  let last = 0;
  let timer;

  // the first page must not wait for a program of 5 MB
  function startAfter(doc) {
    if (stopped) return;
    if (doc.defaultView && !doc.querySelector('canvas')) setTimeout(startAfter, LOOK_AGAIN, doc);
    else start().catch(stop);
  }

  async function start() {
    const [module, url, whole] = await Promise.all([
      readFile('/pdfium/pdfium.wasm', 'arrayBuffer').then((bytes) => WebAssembly.compile(bytes)), workerUrl(), readWhole(file, () => stopped),
    ]);
    if (stopped) return;
    // two pages of a spread at the same time
    workers = [startWorker(url), startWorker(url)];
    await Promise.all(workers.map((worker) => worker.ask('open', { file: whole, module })));
    idle = [...workers];
    ready = !stopped;
  }

  function run() {
    while (idle.length && queue.length) {
      // a page on the screen, then a small picture that somebody waits for, then the pages ahead
      const next = queue.find((job) => job.doc) ?? queue.find((job) => !job.isAhead) ?? queue[0];
      const [job] = queue.splice(queue.indexOf(next), 1);
      if (job.doc && !job.doc.defaultView) { // the reader has turned further
        job.resolve(null);
        continue;
      }
      const worker = idle.pop();
      worker.ask('draw', job.value).catch(() => null).then((page) => {
        job.resolve(page && new ImageData(new Uint8ClampedArray(page.pixels), page.width, page.height));
        idle.push(worker);
        run();
      });
    }
  }

  function add(value, rest) {
    return new Promise((resolve) => {
      queue.push({ value, resolve, ...rest });
      run();
    });
  }

  function drawAhead(scale) {
    const from = Math.min(...shown);
    const step = from < last ? -1 : 1;
    const edge = step > 0 ? Math.max(...shown) : from;
    last = from;
    shown = [];
    for (const job of queue.filter((one) => one.isAhead)) job.resolve(null);
    queue = queue.filter((job) => !job.isAhead);
    const old = ahead;
    ahead = new Map();
    for (let i = 1; i <= AHEAD; i++) {
      const index = edge + step * i;
      if (index < 0 || index >= count) break;
      const drawn = old.get(index);
      ahead.set(index, drawn?.scale === scale ? drawn : { scale, picture: add({ index, scale }, { isAhead: true }) });
    }
  }

  async function draw(index, { scale, width, height }, doc) {
    if (!started && doc) {
      started = true;
      if (file.size <= BIGGEST) setTimeout(startAfter, LOOK_AGAIN, doc);
    }
    if (!ready) return null;
    if (doc) {
      shown.push(index);
      clearTimeout(timer);
      timer = setTimeout(drawAhead, AHEAD_AFTER, scale);
      const drawn = ahead.get(index);
      ahead.delete(index);
      if (drawn?.scale === scale) {
        const waiting = queue.find((job) => job.isAhead && job.value.index === index);
        if (waiting) waiting.isAhead = false; // now somebody waits for it
        const picture = await drawn.picture;
        if (picture?.width === width && picture.height === height) return picture;
      }
    }
    return add({ index, width, height }, { doc });
  }

  function stop() {
    stopped = true;
    ready = false;
    clearTimeout(timer);
    for (const worker of workers) worker.stop();
    for (const job of queue) job.resolve(null);
    queue = [];
    ahead.clear();
  }

  return { draw, stop };
}
