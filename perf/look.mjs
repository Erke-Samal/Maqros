// SPDX-License-Identifier: AGPL-3.0-or-later
// checks of the look: node perf/look.mjs [label] [open|paper|glass|sky|themes]
// a real Chromium with the built site and an empty database in memory. pictures are in perf/results, look at them
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { THEMES } from '../client/src/themes.js';

const [label = 'last', only] = process.argv.slice(2);
const here = import.meta.dirname;
const root = path.dirname(here);
const place = ['open', 'paper', 'glass', 'sky', 'themes'].indexOf(only) + 1; // the parts can run at the same time
const PORT = 3980 + place;
const CDP = 9340 + place;
const SITE = `http://127.0.0.1:${PORT}`;
const [WIDTH, HEIGHT] = [1280, 860];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const children = [];
const start = (...args) => children[children.push(spawn(...args)) - 1];
const stop = () => children.forEach((child) => child.kill());
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stop(); process.exit(1); });

let failed = 0;
function check(good, what) {
  if (!good) failed += 1;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`);
}
async function until(find, what, longest = 10000) {
  const end = Date.now() + longest;
  for (;;) {
    const found = await find();
    if (found) return found;
    if (Date.now() > end) throw new Error(`waited too long: ${what}`);
    await sleep(40);
  }
}

// ---------- the server ----------
start('node', ['src/index.js'], {
  cwd: path.join(root, 'server'),
  env: { ...process.env, PORT, PGLITE_DIR: 'memory://', DATABASE_URL: '', NODE_ENV: 'test' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
await until(async () => (await fetch(`${SITE}/api/health`).catch(() => null))?.ok, 'the server', 15000);
const user = { name: 'look', email: 'look@test.app', password: 'secret123' };
const registered = await fetch(`${SITE}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(user) });
const cookie = registered.headers.get('set-cookie').split(';')[0];
const books = {};
async function add(name, title, body, cover) {
  const res = await fetch(`${SITE}/api/ebooks?${new URLSearchParams({ name, title })}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/octet-stream' }, body });
  if (!res.ok) throw new Error(`${name}: ${await res.text()}`);
  const { id } = await res.json();
  if (cover) await fetch(`${SITE}/api/ebooks/${id}/cover`, { method: 'PUT', headers: { cookie, 'Content-Type': 'image/jpeg' }, body: cover });
  return id;
}
for (const title of ['A drawn cover', 'War and Peace', 'Abai', 'Physics', 'Short stories', 'The history of the steppe', 'Poems']) {
  await add(`${title}.fb2`, title, `<FictionBook><body><p>${title}</p></body></FictionBook>`);
}
const samples = path.join(root, 'samples');
for (const name of fs.readdirSync(samples).filter((one) => /\.(epub|pdf|djvu|fb2|mobi|cbz)$/.test(one)).sort()) {
  const { name: base, ext } = path.parse(name);
  const cover = path.join(samples, 'covers', `${base}.jpg`);
  books[ext.slice(1)] = await add(name, base.replaceAll('-', ' '), fs.readFileSync(path.join(samples, name)), fs.existsSync(cover) && fs.readFileSync(cover));
}

// ---------- the browser ----------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maqros-look-'));
const browser = start('chromium', ['--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, 'about:blank'], { stdio: 'ignore' });
const tab = await until(async () => (await fetch(`http://127.0.0.1:${CDP}/json`).then((r) => r.json()).catch(() => [])).find((one) => one.type === 'page'), 'chromium', 15000);
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve) => { ws.onopen = resolve; });
const waiting = new Map();
const problems = [];
let count = 0;
let slow = 0; // ms, how long the file of a book is held
ws.onmessage = ({ data }) => {
  const { id, result, error, method, params } = JSON.parse(data);
  if (id) waiting.get(id)(result ?? { error });
  if (method === 'Fetch.requestPaused') setTimeout(() => send('Fetch.continueRequest', { requestId: params.requestId }), slow);
  if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
};
function send(method, params) {
  return new Promise((resolve) => {
    waiting.set(++count, resolve);
    ws.send(JSON.stringify({ id: count, method, params }));
  });
}
async function run(js) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(async () => {${js}})()`, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
fs.mkdirSync(path.join(here, 'results'), { recursive: true });
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(here, 'results', `${label}-${name}.png`), Buffer.from(data, 'base64'));
}
async function click(x, y, times = 1) {
  for (let i = 1; i <= times; i += 1) {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: i });
  }
}
async function open(address, ready) {
  await send('Page.navigate', { url: SITE + address });
  await until(() => run(`return location.pathname === ${JSON.stringify(address)} && Boolean(document.querySelector(${JSON.stringify(ready)}))`).catch(() => false), address);
  await sleep(700); // pictures, fonts and the first animations
}
const cover = (id) => `[...document.querySelectorAll('.book a[href="/read/${id}"] .cover')].find((one) => one.getBoundingClientRect().width)`;
const middle = (id, move = true) => run(`const it = ${cover(id)}; if (${move}) { it.scrollIntoView({ block: 'nearest', behavior: 'instant' }); await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))); } const box = it.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2, top: box.top, bottom: box.bottom };`);
const setLook = (look) => run(`localStorage.setItem('look', JSON.stringify(${JSON.stringify(look)}))`);
const booked = `(() => { for (const view of document.querySelectorAll('foliate-view')) for (const { doc } of view.renderer?.getContents?.() ?? []) if (doc?.documentElement) return doc; })()`;

// ---------- a book opens ----------
async function opening() {
  const gone = () => run('return !document.querySelector(\'.opening\') && location.pathname.startsWith(\'/read/\')');
  const cases = {
    'a cover': async (id) => { const { x, y } = await middle(id); await click(x, y); },
    'a double click': async (id) => { const { x, y } = await middle(id); await click(x, y, 2); },
    'a drawn cover': async () => {
      const box = await run('const box = document.querySelector(".book-link .cover-drawn").getBoundingClientRect(); return { x: box.left + 60, y: box.top + 60 }');
      await click(box.x, box.y);
    },
    'a cover half behind the edge': async (id) => {
      await size(WIDTH, 420);
      await run(`const box = ${cover(id)}.getBoundingClientRect(); window.scrollBy(0, box.top + box.height / 2)`);
      await sleep(300);
      const { x, bottom, top } = await middle(id, false);
      check(top < 0 && bottom > 0, `the cover is cut by the edge: ${Math.round(top)}..${Math.round(bottom)}`);
      const y = await run(`for (let y = Math.round(${bottom}) - 3; y > 0; y -= 4) if (${cover(id)}.contains(document.elementFromPoint(${x}, y))) return y; return 0`);
      check(y > 0, 'the cut cover can be pressed');
      await click(x, y);
    },
    'a file that comes in 3 s': async (id) => {
      slow = 3000;
      await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/ebooks/*/file*' }] });
      const { x, y } = await middle(id);
      await click(x, y);
    },
  };
  const ids = [books.epub, books.mobi, null, books.pdf, books.cbz];
  for (const [i, [name, press]] of Object.entries(cases).entries()) {
    await open('/library', '.book .cover');
    await run('window.layers = 0; new MutationObserver((records) => records.forEach((one) => one.addedNodes.forEach((node) => { if (node.classList?.contains("opening")) window.layers += 1; }))).observe(document.body, { childList: true });');
    await press(ids[i]);
    await sleep(1500);
    check(await gone(), `${name}: the layer is gone after 1.5 s`);
    check(await run('return window.layers') === 1, `${name}: it was there once`);
    if (slow) await send('Fetch.disable');
    slow = 0;
    await size(WIDTH, HEIGHT);
  }

  // every frame is stopped at its moment. the page is changed under it as usual
  await open('/library', '.book .cover');
  const { x, y } = await middle(books.epub);
  await run(`window.frames95 = []; let last = performance.now(); const next = (now) => { window.frames95.push(now - last); last = now; if (window.frames95.length < 45) requestAnimationFrame(next); }; requestAnimationFrame(next);`);
  await click(x, y);
  await sleep(1500);
  console.log(`     95% of frames are shorter than ${Math.round(await run('return window.frames95.slice(1).sort((a, b) => a - b)[Math.floor(window.frames95.length * 0.95) - 1]'))} ms`);
  await open('/library', '.book .cover');
  await run(`${cover(books.epub)}.click(); window.motions = document.getAnimations().filter((one) => one.effect.target?.closest?.('.opening')); window.motions.forEach((one) => one.pause());`);
  for (const at of [0, 120, 240, 360]) {
    await run(`window.motions.forEach((one) => { one.currentTime = ${at}; }); await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));`);
    await shot(`open-${at}`);
  }
  await run('window.motions.forEach((one) => one.finish())');
  await sleep(1200);
  check(await gone(), 'the stopped layer is gone too');

  await run('document.querySelector(\'.reader-bar a[href^="/library"]\').click()');
  await sleep(1500);
  check(await run('return !document.querySelector(\'.opening\') && location.pathname.startsWith(\'/library\')'), 'the book is closed, the layer is gone');
}

// ---------- the paper of a book ----------
const system = (value) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
const colorOf = (hex) => `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
async function paper() {
  // the first page is a cover, the colors are seen on a page with text
  async function read(id) {
    await open(`/read/${id}`, 'foliate-view');
    await until(() => run(`return Boolean(${booked})`), 'the first page of the book');
    await run(`await document.querySelector('foliate-view').goToFraction(0.3)`);
    await until(() => run(`return ${booked}?.body.textContent.trim().length > 200`), 'a page with text');
  }
  // the same page goes from one look to another one, nobody opens it again
  async function follows(what, bg, change) {
    const before = Date.now();
    await change();
    const good = await until(() => run(`const doc = ${booked}; return getComputedStyle(doc.documentElement).backgroundColor === '${colorOf(bg)}' && getComputedStyle(document.querySelector('.reader')).getPropertyValue('--paper') === '${bg}'`), what, 1000).catch(() => false);
    check(good, `${what}: the page is ${bg}${good ? ` after ${Date.now() - before} ms` : ''}`);
  }
  const ids = Object.keys(THEMES);
  await system('light');
  await setLook({ theme: ids[0], night: 'forest', auto: true });
  await read(books.epub);
  await follows('the first theme', THEMES[ids[0]].bg, () => {});
  await follows('the system goes to the night', THEMES.forest.bg, () => system('dark'));
  await follows('and back to the day', THEMES[ids[0]].bg, () => system('light'));
  for (const id of ids.slice(1)) {
    await follows(`the next theme, ${id}`, THEMES[id].bg, () => run('window.dispatchEvent(new KeyboardEvent("keydown", { key: "t", code: "KeyT", altKey: true, bubbles: true }))'));
  }
  for (const theme of ids) {
    await setLook({ theme });
    for (const kind of ['epub', 'pdf']) {
      await read(books[kind]);
      await sleep(500);
      await shot(`${theme}-${kind}`);
    }
    // the middle of a turn: the page fades in over the paper, not over a black or white sheet
    const spot = async () => {
      await sleep(300);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      return run(`const picture = await createImageBitmap(new Blob([Uint8Array.from(atob('${data}'), (one) => one.charCodeAt(0))])); const canvas = new OffscreenCanvas(picture.width, picture.height).getContext('2d'); canvas.drawImage(picture, 0, 0); return [...canvas.getImageData(picture.width / 2 + 40, 90, 1, 1).data.slice(0, 3)]`);
    };
    const turn = await run(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true })); const end = performance.now() + 3000; while (performance.now() < end) { window.turning = document.querySelector('.reader-host').getAnimations()[0]; if (window.turning) { window.turning.pause(); window.turning.currentTime = window.turning.effect.getComputedTiming().duration * 0.3; return true; } await new Promise((resolve) => requestAnimationFrame(resolve)); } return false`);
    const half = turn && await spot();
    if (turn) await run('window.turning.finish()');
    const whole = turn && await spot();
    const gray = await run("return getComputedStyle(document.querySelector('.reader-stage')).backgroundColor !== 'rgba(0, 0, 0, 0)'"); // a white page comes in over a gray table
    check(turn && half.every((v, i) => Math.abs(v - whole[i]) <= (gray ? 16 : 4)), `${theme}: a PDF page is turned over the same paper: ${half}, then ${whole}`);
  }
}

// ---------- the glass ----------
async function glass() {
  const point = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  const simple = () => run('return document.documentElement.hasAttribute("data-simple")');
  const edge = (selector) => run(`const { filter, display } = getComputedStyle(document.querySelector('${selector}'), '::before'); return display === 'none' ? '' : filter`);
  await setLook({ theme: 'glass' });
  await open('/library', '.sidebar');
  await sleep(500);
  check((await edge('.sidebar')).includes('#lens'), 'the edge of the side panel bends the light');
  await point(130, 420);
  await sleep(400);
  const lightAt = (selector) => run(`const spot = document.querySelector('${selector} > .glass-light.on > div'); if (!spot) return null; const { left, top, width } = spot.getBoundingClientRect(); return [Math.round(left + width / 2), Math.round(top + width / 2)]`);
  check(String(await lightAt('.sidebar')) === '130,420', `the shine is under the pointer: ${await lightAt('.sidebar')}`);
  await shot('sidebar');
  await point(700, 500);
  await sleep(400);
  check(!await lightAt('.sidebar'), 'it is gone with the pointer');
  await run(`document.querySelector('.popover-place > button').click()`);
  await sleep(500);
  check((await edge('.popover:not([hidden])')).includes('#lens'), 'the same edge on a menu');
  const middleOf = (selector) => run(`const { left, top, width, height } = document.querySelector('${selector}').getBoundingClientRect(); return [Math.round(left + width / 2), Math.round(top + height / 2)]`);
  await point(...await middleOf('.popover:not([hidden])'));
  await sleep(400);
  await shot('menu');
  await run('document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })); document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "?", code: "Slash", shiftKey: true, bubbles: true }))');
  await until(() => run('return Boolean(document.querySelector("dialog[open]"))'), 'the window with the keys');
  await sleep(400);
  const [x, y] = await middleOf('dialog[open]');
  await point(x, y);
  await sleep(300);
  check(Boolean(await lightAt('dialog')), 'the shine is in a window too');
  await shot('dialog');
  // the time of a frame while the pointer moves over the glass
  const frames = run('const all = []; let before; const end = performance.now() + 2000; await new Promise((done) => { const next = (now) => { if (before) all.push(now - before); before = now; if (now > end) done(); else requestAnimationFrame(next); }; requestAnimationFrame(next); }); return all');
  for (let i = 0; i < 100; i += 1) { await point(x + Math.round(150 * Math.sin(i / 9)), y + Math.round(120 * Math.cos(i / 7))); await sleep(16); }
  const all = (await frames).sort((a, b) => a - b);
  console.log(`     ${all.length} frames, 95% are not longer than ${Math.round(all[Math.floor(all.length * 0.95)])} ms, simple glass: ${await simple()}`);
  await run('const list = document.querySelector("dialog[open]"); list.scrollTop = 100');
  await sleep(200);
  check(await run('const list = document.querySelector("dialog[open]"); return list.scrollTop === 0 || getComputedStyle(list, "::before").visibility === "hidden"'), 'a scrolled window does not carry its edge away');
  await run('document.documentElement.setAttribute("data-simple", "")');
  check(!await edge('dialog[open]') && !await edge('.sidebar') && await run('return getComputedStyle(document.querySelector("dialog[open]")).backdropFilter === "none"'), 'the simple glass has no lens and no blur');
  await sleep(200);
  await shot('simple');
  await setLook({ theme: 'glass', motion: false });
  await open('/settings', '.theme-cards');
  await point(130, 420);
  await sleep(300);
  check(!await lightAt('.sidebar'), 'no shine when nothing may move');
  await open('/settings', '.switch');
  await sleep(300);
  await run('document.querySelector(".switch").scrollIntoView({ block: "center" })');
  await sleep(200);
  await shot('switches');
}

// ---------- the light that moves ----------
async function sky() {
  const moving = (state = 'running') => run(`return document.getAnimations().filter((one) => one.effect.target?.matches?.('.sky canvas') && one.playState === '${state}').length`);
  const layers = () => run('return document.querySelectorAll(".sky canvas").length');
  // UTC+0 and 14 hours before and after it: some zone always has the wanted hour
  const hour = (wanted) => {
    let shift = wanted - new Date().getUTCHours();
    if (shift > 12) shift -= 24;
    if (shift < -12) shift += 24;
    return send('Emulation.setTimezoneOverride', { timezoneId: `Etc/GMT${shift > 0 ? '-' : '+'}${Math.abs(shift)}` });
  };
  await setLook({ theme: 'aurora' });
  for (const [name, at] of [['morning', 7], ['day', 12], ['evening', 19], ['night', 23]]) {
    await hour(at);
    await open('/library', '.book .cover');
    check(await layers() === 3 && await moving() === 3, `${name}: three clouds move`);
    await shot(`sky-${name}`);
  }
  // no edge of a cloud comes into the window, at every end of its way
  const edges = await run(`const bad = []; for (const one of document.getAnimations().filter(({ effect }) => effect.target?.matches?.('.sky canvas'))) { one.pause(); for (const part of [0, 0.5, 1]) { one.currentTime = one.effect.getTiming().duration * part; const { left, top, right, bottom } = one.effect.target.getBoundingClientRect(); if (left > 0 || top > 0 || right < innerWidth || bottom < innerHeight) bad.push([left, top, right, bottom].map(Math.round).join()); } one.play(); } return bad.join(' ')`);
  check(!edges, `the clouds are wider than their way ${edges}`);
  // another time of the day
  const back = () => run('return document.documentElement.style.getPropertyValue("--aurora")');
  const before = await back();
  await hour(7);
  await run('document.dispatchEvent(new Event("visibilitychange"))');
  await sleep(2000);
  check(await layers() === 6, 'the new sky comes over the old one');
  await shot('sky-change');
  await sleep(2800);
  check(await layers() === 3 && await moving() === 3, 'the old one is gone');
  check(await back() !== before, 'the still picture is of the new sky too');
  // peace
  await run('Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange"))');
  await sleep(200);
  check(await moving('paused') === 3, 'a hidden window: the clouds stand');
  await run('delete document.hidden; document.dispatchEvent(new Event("visibilitychange"))');
  await sleep(200);
  check(await moving() === 3, 'and move again');
  await run('document.documentElement.setAttribute("data-simple", "")');
  check(await moving('paused') === 3, 'a slow computer: they stand');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await open('/library', '.book .cover');
  check(await moving() === 0 && await layers() === 3, 'less motion in the system: the picture stays, nothing moves');
  await send('Emulation.setEmulatedMedia', { features: [] });
  await setLook({ theme: 'aurora', motion: false });
  await open('/library', '.book .cover');
  check(await moving() === 0 && await layers() === 3, 'no animations in the settings: the same');
  await setLook({ theme: 'aurora' });
  await open('/library', '.book .cover');
  const { x, y } = await middle(books.epub);
  await click(x, y);
  await until(() => run(`return Boolean(${booked})`), 'the book');
  await sleep(800);
  check(await layers() === 0 && await moving() === 0, 'nothing moves behind a book');
  await run('document.querySelector(\'.reader-bar a[href^="/library"]\').click()');
  await sleep(1500);
  check(await layers() === 3 && await moving() === 3, 'the clouds are back after the book');
  await send('Emulation.setTimezoneOverride', { timezoneId: '' });
}

// ---------- every theme ----------
async function themes() {
  const tones = `[...document.querySelectorAll('.cover-drawn')].map((one) => getComputedStyle(one).backgroundImage).join()`;
  const seen = new Set();
  for (const theme of Object.keys(THEMES)) {
    await setLook({ theme });
    await open('/library', '.book .cover-drawn');
    const { drawn, font, loaded } = await run(`await document.fonts.ready; const { fontFamily: font } = getComputedStyle(document.querySelector('.book-title')); return { drawn: ${tones}, font, loaded: [...document.fonts].some((one) => one.family === font.split(',')[0] && one.status === 'loaded') }`);
    check(drawn.includes('gradient') && !seen.has(drawn), `${theme}: drawn covers of its own`);
    seen.add(drawn);
    check(loaded, `${theme}: titles are in ${font.split(',')[0]}`);
    await shot(`${theme}-shelf`);
    await run('document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "?", code: "Slash", shiftKey: true, bubbles: true }))');
    await until(() => run('return Boolean(document.querySelector("dialog[open]"))'), 'the window with the keys');
    await sleep(500);
    await shot(`${theme}-dialog`);
    await open('/settings', '.theme-cards');
    await shot(`${theme}-settings`);
  }
}

const parts = { open: opening, paper, glass, sky, themes };
try {
  for (const domain of ['Page', 'Runtime']) await send(`${domain}.enable`);
  await size(WIDTH, HEIGHT);
  await send('Page.navigate', { url: `${SITE}/login` });
  await until(() => run('return location.pathname === "/login" && document.readyState === "complete"').catch(() => false), 'the first page');
  await run(`await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify({ email: user.email, password: user.password }))} }); localStorage.setItem('language', 'ru');`);
  if (only && !parts[only]) throw new Error(`no such part: ${only}`);
  for (const [name, part] of Object.entries(parts)) {
    if (only && only !== name) continue;
    console.log(`\n${name}`);
    await part();
  }
  check(!problems.length, `no errors in the page ${problems.join('\n')}`);
} catch (err) {
  console.error(err);
  failed += 1;
} finally {
  ws.close();
  const closed = new Promise((resolve) => { browser.once('exit', resolve); });
  stop();
  await closed;
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
process.exitCode = failed ? 1 : 0;
