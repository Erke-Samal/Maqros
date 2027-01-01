// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what the tests do inside the window, with the same buttons as a reader. every function here is one step
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp } from './driver.mjs';

export const samples = path.resolve(import.meta.dirname, '../../samples');
export const BOOKS = ['alice-in-wonderland.epub', 'time-machine.fb2', 'sherlock-holmes.mobi', 'calculus-made-easy.pdf', 'foundations-of-geometry.djvu', 'alice-illustrations.cbz'];

const opened = []; // [dataDir, app]

// the folder of one test. at the end the windows that use it are closed first, then it is deleted
export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maqros-app-'));
  t.after(async () => {
    for (const [dataDir, app] of opened) if (dataDir === dir) await app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  return dir;
}

// these functions are available in every run()
const HELPERS = `
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const until = async (check, ms = 10000) => {
    for (const end = performance.now() + ms; performance.now() < end; await sleep(20)) { const value = await check(); if (value) return value; }
    throw new Error('waited too long for ' + check + ' on ' + location.pathname + ': ' + document.body.innerText.slice(0, 300));
  };
  const click = async (selector) => (await until(() => $(selector + ':not(:disabled)'))).click();
  const byText = (selector, text) => $$(selector).find((element) => element.textContent.trim() === text);
  // a row of the list behind the three dots of the reader
  const more = async (text) => { if (!$('.popover-menu')) await click('.reader-bar [aria-label="More"]');
    (await until(() => $$('.popover-menu button').find((row) => row.querySelector('span').firstChild.textContent === text))).click(); };
  const inMenu = async (title, name) => { // the row of the menu of a book
    await click('[aria-label^="Actions:"]' + (title && '[aria-label*="' + title + '"]')); // '' = the only book
    (await until(() => byText('dialog .book-menu :is(button, a)', name))).click(); await until(() => !$('dialog .book-menu'));
  };
  const tab = async (text) => (await until(() => byText('.tabs button', text))).click(); // of the settings
  const type = (input, value) => { // React listens to the real setter
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const core = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
  const titleOf = (element) => element.textContent.replaceAll('\u00AD', ''); // long words of a title have soft hyphens
  const titles = () => $$('.book-title').map(titleOf);
  // a card is a link with the cover, and the title is a link to the page of the book
  const bookLink = (check) => $$('.book').find((book) => check(titleOf(book.querySelector('.book-title'))))?.querySelector('.book-link');
  const choose = (files) => {
    const list = new DataTransfer();
    for (const file of files) list.items.add(file);
    const input = $('input[type=file]');
    input.files = list.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const bytes = (base64) => Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
  const view = () => $('foliate-view');
`;

// the translation lies in the text of the book, the bar has only its buttons
export const BAR = `
  const bar = () => $('.translation-bar');
  const openBar = async () => { await more('Translation of the chapter'); await until(bar); };
  const language = async (code) => { const select = await until(() => $('.translation-bar select')); select.value = code; select.dispatchEvent(new Event('change', { bubbles: true })); };
  const pageDoc = () => view().lastLocation.range.startContainer.ownerDocument;
  const translated = () => [...pageDoc().querySelectorAll('[data-translation]')];
  const shown = () => { // the translated paragraphs that begin on this page
    const { range } = view().lastLocation;
    return translated().filter((one) => range.intersectsNode(one)).map((one) => one.textContent);
  };
`;

// the last argument can be { env, firstSteps }
export async function open(dataDir, ...args) {
  const { env, firstSteps } = typeof args.at(-1) === 'object' ? args.pop() : {};
  const app = await openApp({ dataDir, args, env });
  opened.push([dataDir, app]);
  const run = (js, ...args) => app.run(HELPERS + js, ...args);
  // the setup and the lesson of the first start have their own test
  const steps = await run(`const first = !localStorage.getItem('first-steps'); if (first) localStorage.setItem('first-steps', 'done'); return first`);
  if (steps && !args.length && !firstSteps) {
    await run(`window.old = true; setTimeout(() => location.reload(), 50);`);
    // a question asked in the middle of the reload has no answer, so it is asked again
    for (let i = 0, fresh = false; i < 40 && !fresh; i += 1) {
      await new Promise((done) => setTimeout(done, 250));
      fresh = await run(`return !window.old && document.readyState === 'complete'`).catch(() => false);
    }
  }
  if (firstSteps) await run(`localStorage.removeItem('first-steps');`);
  if (!args.length) await run(`await until(() => $('.library') && !$('.library [role=status]'));`);
  return {
    ...app,
    run,

    async add(...files) {
      const list = files.map((file) => ({ name: path.basename(file), data: fs.readFileSync(file).toString('base64') }));
      await run(`const count = () => Number($('.case-all .muted')?.textContent) || $$('.book').length; // the showcase of a phone has no list
        const before = count();
        choose(arguments[0].map(({ name, data }) => new File([bytes(data)], name)));
        await until(() => count() === before + arguments[0].length || $('.failed'), 40000);
        if ($('.failed')) throw new Error($('.failed').innerText);
        await until(() => !$('.uploading'));`, list);
    },

    // opens a book from the shelf and waits for its first page
    read: (title) => run(`(await until(() => bookLink((title) => title === arguments[0]))).click();
      await until(() => $('.reader input[type=range]:not(:disabled)'));`, title),
    toShelf: () => run(`if ($('.reader-bar')) await click('.reader-bar a'); await until(() => $('.shelf-grid') && !$('.library .empty[role=status]'));`),

    // selects a word on the page that is on the screen and lets the button of the mouse go
    // the text of a pdf comes a bit later than its picture. null = there are no words
    select: () => run(`
      const findWord = () => {
        const visible = view().lastLocation?.range;
        for (const { doc } of view().renderer.getContents()) {
          if (!doc?.body) continue;
          const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
          for (let node; (node = walker.nextNode());) {
            const word = /[\\p{L}\\u00AD]{7,}/u.exec(node.data);
            if (!word || node.parentElement.closest('script, style, title')) continue;
            if (visible?.startContainer.ownerDocument === doc && !visible.intersectsNode(node)) continue;
            if (node === visible?.startContainer && word.index < visible.startOffset) continue; // it is on the page before
            const range = doc.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            return { doc, range, text: word[0].replaceAll('\\u00AD', '') };
          }
        }
      };
      const word = await until(findWord, 3000).catch(() => null);
      if (!word) return null;
      word.doc.getSelection().removeAllRanges();
      word.doc.getSelection().addRange(word.range);
      word.doc.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      await until(() => $('.selection-menu'));
      return word.text;`),
  };
}
