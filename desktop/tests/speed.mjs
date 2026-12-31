// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node desktop/tests/speed.mjs [books|library]
// how fast the app opens and turns the sample books, and scrolls a shelf of 500. close other heavy programs first
// "interface" is the part of a turn that React needs to show the new place: slider, percent, chapter
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BOOKS, open, samples } from './page.mjs';

const only = process.argv[2];
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const round = (ms) => Math.round(ms * 10) / 10;

async function withApp(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maqros-speed-'));
  const app = await open(dir);
  try {
    await work(app, dir);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

const READY = `
  const docs = () => (view()?.renderer?.getContents?.() ?? []).map((page) => page?.doc).filter((doc) => doc?.body?.childNodes.length);
  const drawn = (doc) => {
    const canvas = doc.querySelector('canvas');
    if (canvas) return canvas.width > 0;
    if (doc.querySelector('#canvas')) return false; // pdf.js did not draw it yet
    const image = doc.querySelector('body > img:only-child');
    return !image || (image.complete && image.naturalWidth > 0);
  };
  const ready = () => docs().length > 0 && docs().every(drawn);
`;

async function measureBooks(app) {
  await app.add(...BOOKS.map((name) => path.join(samples, name)));
  const rows = {};
  const books = await app.run(`return (await core('books')).map(({ title, format }) => ({ title, format }))`);
  for (const { title, format } of books) {
    const opens = [];
    let result;
    for (let i = 0; i < 3; i++) {
      result = await app.run(`${READY}
        const link = await until(() => bookLink((title) => title === arguments[0]));
        let start = performance.now();
        link.click();
        await until(ready);
        const opened = performance.now() - start;
        if (!arguments[1]) return { opened };
        await until(() => $('.reader input[type=range]:not(:disabled)'));
        await sleep(700);
        const turns = [], shown = [];
        for (let i = 0; i < 8; i++) {
          start = performance.now();
          await view().next();
          await until(ready);
          turns.push(performance.now() - start);
          await sleep(150);
          // the same event once more with another percent: now only React has work
          const detail = { ...view().lastLocation, fraction: 0.4 + i / 50 };
          shown.push(await new Promise((resolve, reject) => {
            setTimeout(() => reject(new Error('the interface did not change')), 3000);
            new MutationObserver((_, observer) => { observer.disconnect(); resolve(performance.now() - start); })
              .observe($('.reader'), { subtree: true, childList: true, attributes: true, characterData: true });
            start = performance.now();
            view().dispatchEvent(new CustomEvent('relocate', { detail }));
          }));
          await sleep(50);
        }
        return { opened, turns, shown };`, title, i === 2);
      opens.push(result.opened);
      await app.toShelf();
    }
    const turn = median(result.turns);
    const react = median(result.shown);
    rows[format] = {
      'open, ms': round(median(opens)), 'turn, ms': round(turn), 'slowest turn, ms': round(Math.max(...result.turns)),
      'interface, ms': round(react), 'interface, %': Math.round((100 * react) / (turn + react)),
    };
  }
  console.table(rows);
}

async function measureLibrary(app) {
  const dir = path.join(samples, 'covers');
  const covers = fs.readdirSync(dir).filter((name) => /\.jpe?g$/.test(name)).map((name) => fs.readFileSync(path.join(dir, name)).toString('base64'));
  // past the interface: the shelf is measured here, not the adding
  await app.run(`const covers = arguments[0].map(bytes);
    const send = (command, data, headers) => window.__TAURI_INTERNALS__.invoke(command, data, { headers });
    const encoder = new TextEncoder();
    for (let i = 0; i < 500; i++) {
      const book = encoder.encode('<FictionBook><body><section><p>' + i + '</p></section></body></FictionBook>');
      const { id } = await send('add_book', book, { 'x-name': i + '.fb2', 'x-title': 'Book%20' + i, 'x-author': '' });
      await send('set_cover', covers[i % covers.length], { 'x-id': id });
    }`, covers);
  const runs = [];
  for (let i = 0; i < 3; i++) {
    runs.push(await app.run(`
      await click('a[href="/notes"]');
      await until(() => !$('.shelf-grid'));
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      let start = performance.now();
      await click('a[href="/library"]');
      await until(() => $$('.book').length === 500);
      await frame();
      const opened = performance.now() - start;
      await sleep(500);
      const frames = [];
      let last = await frame();
      for (let i = 0; i < 120; i++) {
        window.scrollBy(0, 120);
        $('main')?.scrollBy(0, 120);
        const now = await frame();
        frames.push(now - last);
        last = now;
      }
      frames.sort((a, b) => a - b);
      return { opened, half: frames[60], slow: frames[113], worst: frames.at(-1) };`));
  }
  const of = (key) => round(median(runs.map((run) => run[key])));
  console.table({ '500 books': {
    'open, ms': of('opened'), 'frame, ms': of('half'), 'frame 95%, ms': of('slow'), 'worst frame, ms': of('worst'),
  } });
}

if (only !== 'library') await withApp(measureBooks);
if (only !== 'books') await withApp(measureLibrary);
