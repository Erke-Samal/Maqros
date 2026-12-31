// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// speed test: node perf/run.mjs [chromium|webkit] [label] [samples|heavy|library]
// one part takes less than a minute, without the third word all of them run
// starts the built site with an empty database in memory, so real books are never touched. `sh perf/books.sh` first
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [engine = 'chromium', label = 'last', only] = process.argv.slice(2);
const here = import.meta.dirname;
const root = path.dirname(here);
const PORT = engine === 'webkit' ? 3998 : 3999;
const URL_ = `http://127.0.0.1:${PORT}`;
const BOOKS = 500;
const TURNS = 6;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const started = [];
const stop = () => started.forEach((child) => child.kill());
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stop(); process.exit(1); });
const start = (...args) => started[started.push(spawn(...args)) - 1];

start('node', ['src/index.js'], {
  cwd: path.join(root, 'server'),
  env: { ...process.env, PORT, PGLITE_DIR: 'memory://', DATABASE_URL: '', NODE_ENV: 'test' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
for (let i = 0; !(await fetch(`${URL_}/api/health`).catch(() => null))?.ok; i++) {
  if (i > 60) throw new Error('the server did not start');
  await sleep(250);
}

async function register(name) {
  const user = { name, email: `${name}@test.app`, password: 'secret123' };
  const res = await fetch(`${URL_}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(user) });
  return { user, cookie: res.headers.get('set-cookie').split(';')[0] };
}
async function add(cookie, name, title, body) {
  const res = await fetch(`${URL_}/api/ebooks?${new URLSearchParams({ name, title })}`, {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/octet-stream' }, body,
  });
  if (!res.ok) throw new Error(`${name}: ${await res.text()}`);
  return res.json();
}
const login = ({ email, password }) => `const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: '${JSON.stringify({ email, password })}' }); return JSON.stringify({ ok: res.ok });`;

const reader = await register('reader');
const books = [];
const folders = { samples: path.join(root, 'samples'), heavy: path.join(here, '.books') };
for (const [part, dir] of Object.entries(folders)) {
  if (only && only !== part) continue;
  for (const name of fs.readdirSync(dir).filter((n) => /\.(epub|pdf|djvu|fb2|mobi|cbz)$/.test(n)).sort()) {
    const { id } = await add(reader.cookie, name, name, fs.readFileSync(path.join(dir, name)));
    books.push({ id, name });
  }
}
const withLibrary = !only || only === 'library';
const collector = await register('collector');
for (let i = 1; withLibrary && i <= BOOKS; i++) await add(collector.cookie, `${i}.fb2`, `Book ${i}`, `<FictionBook><body><p>${i}</p></body></FictionBook>`);

const probe = `const TURNS = ${TURNS};\n${fs.readFileSync(path.join(here, 'probe.js'), 'utf8')}`;
const library = `const BOOKS = ${BOOKS};\n${fs.readFileSync(path.join(here, 'library.js'), 'utf8')}`;
const jobs = [
  { url: `${URL_}/login`, js: login(reader.user) },
  ...books.map(({ id, name }) => ({ name, url: `${URL_}/read/${id}`, js: probe })), // from the server
  ...books.map(({ id, name }) => ({ name, again: true, url: `${URL_}/read/${id}`, js: probe })), // maybe from this device
  ...(withLibrary ? [
    { url: `${URL_}/login`, js: login(collector.user) },
    { name: `library of ${BOOKS} books`, url: `${URL_}/library`, js: library },
  ] : []),
];

async function inWebkit() {
  const py = start('python3', [path.join(here, 'webkit.py')], { stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, WEBKIT_DISABLE_COMPOSITING_MODE: '1', WEBKIT_DISABLE_DMABUF_RENDERER: '1' } });
  py.stdin.end(JSON.stringify(jobs));
  let text = '';
  for await (const part of py.stdout) text += part;
  return text.trim().split('\n').map((line) => JSON.parse(line));
}

// Chromium also tells where the time went: my code with React, the reading engine, layout
async function inChromium() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maqros-perf-'));
  const browser = start('chromium', ['--headless=new', '--remote-debugging-port=9334', `--user-data-dir=${profile}`, '--window-size=1280,860', 'about:blank'], { stdio: 'ignore' });
  let page;
  for (let i = 0; !page; i++) {
    if (i > 60) throw new Error('chromium did not start');
    await sleep(250);
    page = (await fetch('http://127.0.0.1:9334/json').then((r) => r.json()).catch(() => [])).find((t) => t.type === 'page');
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => { ws.onopen = resolve; });
  const waiting = new Map();
  let id = 0;
  let onLoad;
  ws.onmessage = ({ data }) => {
    const { id: answer, result, error, method } = JSON.parse(data);
    if (answer) waiting.get(answer)(result ?? { error });
    if (method === 'Page.loadEventFired') onLoad?.();
  };
  const send = (method, params) => new Promise((resolve) => {
    waiting.set(++id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  for (const domain of ['Page', 'Profiler', 'Performance']) await send(`${domain}.enable`);
  const metrics = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

  const results = [];
  for (const { url, js, name } of jobs) {
    const loaded = new Promise((resolve) => { onLoad = resolve; });
    await send('Page.navigate', { url });
    await loaded;
    await send('Profiler.start');
    const before = await metrics();
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(async () => {${js}})()`, awaitPromise: true, returnByValue: true });
    const after = await metrics();
    const { profile: cpu } = await send('Profiler.stop');
    const own = new Map(cpu.nodes.map((node) => [node.id, node.callFrame.url]));
    let app = 0;
    cpu.samples.forEach((node, i) => { if (own.get(node).includes('/assets/')) app += cpu.timeDeltas[i] / 1000; });
    const busy = (after.TaskDuration - before.TaskDuration) * 1000;
    if (process.env.VERBOSE) console.error(name, result?.value ?? exceptionDetails);
    results.push({ ...(exceptionDetails ? { error: exceptionDetails.text } : JSON.parse(result.value)), busy: Math.round(busy), app: Math.round(app) });
  }
  ws.close();
  ws.close();
  const closed = new Promise((resolve) => { browser.once('exit', resolve); });
  browser.kill();
  await closed;
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); // 40 MB every time
  return results;
}

try {
  const results = await (engine === 'webkit' ? inWebkit() : inChromium());
  const rows = {};
  jobs.forEach(({ name, again }, i) => {
    if (!name) return;
    const { open, turns, error, search, found, frame95, busy, app } = results[i] ?? { error: 'no answer' };
    const row = (rows[name] ??= {});
    if (error) row.error = error;
    row[again ? 'open again' : 'open'] = open;
    if (turns?.length) Object.assign(row, { turn: median([...(row.all ?? []), ...turns]), 'slowest turn': Math.max(row['slowest turn'] ?? 0, ...turns), all: [...(row.all ?? []), ...turns] });
    if (search !== undefined) Object.assign(row, { search, found, frame95 });
    if (busy) row['app %'] = Math.round((app / busy) * 100);
  });
  for (const row of Object.values(rows)) delete row.all;
  console.log(`${engine}, ${label}, milliseconds`);
  console.table(rows);
  fs.mkdirSync(path.join(here, 'results'), { recursive: true });
  fs.writeFileSync(path.join(here, 'results', `${label}-${engine}${only ? `-${only}` : ''}.json`), `${JSON.stringify(rows, null, 2)}\n`);
  if (Object.values(rows).some((row) => row.error)) process.exitCode = 1;
} finally {
  stop();
}
