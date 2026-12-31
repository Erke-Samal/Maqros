// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/aloud.mjs, reading aloud. a small script stands for the voice: it writes down what it gets
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const TOOLS = `
  const key = (code) => document.dispatchEvent(new KeyboardEvent('keydown', { key: code.at(-1).toLowerCase(), code, bubbles: true, cancelable: true }));
  const bar = () => $('.auto-bar');
  const spoken = () => {
    for (const { doc } of view().renderer.getContents()) for (const range of doc?.defaultView?.CSS.highlights.get('speech') ?? []) return range.toString().replaceAll('\\u00AD', '').replace(/\\s+/g, ' ').trim();
  };
  const press = (label) => bar().querySelector('[aria-label="' + label + '"]').click();
`;

async function start(t, seconds = 0.3) {
  const dir = tempDir(t);
  const programs = path.join(dir, 'programs');
  const heard = path.join(dir, 'heard');
  fs.mkdirSync(programs);
  fs.writeFileSync(heard, '');
  // one line for a sentence: language, speed, text
  fs.writeFileSync(path.join(programs, 'spd-say'), `#!/bin/sh
[ "$1" = --cancel ] && { echo cancel >> '${heard}'; exit; }
printf '%s|%s|%s\\n' "$3" "$5" "$7" >> '${heard}'
exec sleep ${seconds}
`, { mode: 0o755 });
  const app = await open(dir, { env: { PATH: `${programs}:${process.env.PATH}` } });
  return {
    app,
    run: (js) => app.run(TOOLS + js),
    lines: () => fs.readFileSync(heard, 'utf8').split('\n').filter((line) => line && line !== 'cancel').map((line) => line.split('|')),
    cancelled: () => fs.readFileSync(heard, 'utf8').includes('cancel'),
  };
}

const read = async ({ app }, name) => {
  await app.add(path.join(samples, name));
  const [title] = await app.run('return titles()');
  await app.read(title);
};

test('sentences are read one after another and the pages follow', { timeout: 100000 }, async (t) => {
  const it = await start(t);
  await read(it, 'alice-in-wonderland.epub');
  const first = await it.run(`
    await view().goTo(4); await sleep(300);
    const page = view().lastLocation.cfi;
    key('KeyS'); await until(bar); const sentence = await until(spoken);
    await until(() => view().lastLocation.cfi !== page, 25000);
    await sleep(400);
    const seen = view().lastLocation.range; const words = spoken();
    return { sentence, here: !words || seen.toString().replaceAll('\\u00AD', '').replace(/\\s+/g, ' ').includes(words.slice(0, 12)) };`);
  if (process.env.SHOTS) await it.app.screenshot(path.join(process.env.SHOTS, 'aloud.png'));
  assert.ok(first.here, 'the spoken sentence is on the screen');
  const lines = it.lines();
  assert.equal(lines[0][0], 'en');
  assert.equal(lines[0][1], '0');
  assert.equal(lines[0][2], first.sentence);
  assert.equal(new Set(lines.map(([, , text]) => text)).size, lines.length, 'nothing is read twice');

  // a pause repeats the same sentence, the speed goes to the voice
  // it is pressed while a sentence is marked: between two of them the next one would be right
  const pause = await it.run(`const sentence = await until(spoken); press('Pause'); await until(() => bar().querySelector('[aria-label="Go on"]')); await sleep(300); return { sentence, left: spoken() ?? null };`);
  assert.equal(pause.left, null);
  assert.ok(it.cancelled());
  const before = it.lines();
  await it.run(`await sleep(500);`);
  assert.equal(it.lines().length, before.length);
  await it.run(`press('Faster'); await sleep(50); press('Go on'); await until(spoken);`);
  for (let i = 0; i < 50 && it.lines().length === before.length; i += 1) await new Promise((done) => setTimeout(done, 100)); // the voice writes it a bit later
  const again = it.lines()[before.length];
  assert.equal(again[2], pause.sentence);
  assert.equal(again[1], '5');

  // a page turned by hand: it goes on from there
  await it.run(`await view().goTo(8); await sleep(1200); const place = view().lastLocation.section.current; if (place !== 8) throw new Error('it went back to ' + place);
    key('KeyS'); await until(() => !bar()); await sleep(200); if (spoken()) throw new Error('the mark stayed');`);
});

test('the end of a chapter, selected words and a pdf', { timeout: 100000 }, async (t) => {
  const it = await start(t, 0.05);
  await read(it, 'alice-in-wonderland.epub');
  await it.run(`await view().goTo(4); await until(() => view().lastLocation.section.current === 4);`); // the cover has no text
  await it.app.select();
  const chosen = await it.run(`
    const words = view().renderer.getContents()[0].doc.getSelection().toString().replaceAll('\\u00AD', '');
    key('KeyS'); await until(bar); return words;`);
  await it.run(`const chapter = view().lastLocation.section.current; await until(() => view().lastLocation.section.current > chapter, 60000); key('KeyS'); await until(() => !bar());`);
  assert.ok(chosen);
  assert.ok(it.lines()[0][2].includes(chosen), `${it.lines()[0][2]} has ${chosen}`);

  await it.app.toShelf();
  await it.app.add(path.join(samples, 'calculus-made-easy.pdf'));
  await it.app.read((await it.app.run('return titles()')).find((title) => !title.startsWith('Alice')));
  const count = it.lines().length;
  const pages = await it.run(`
    await view().goTo(10); await sleep(500); const page = view().lastLocation.section.current;
    key('KeyS'); await until(spoken); await until(() => view().lastLocation.section.current > page + 1, 30000);
    key('KeyS'); await until(() => !bar()); return page;`);
  assert.equal(pages, 10);
  assert.ok(it.lines().length > count + 5);
});

test('without a voice the reader is told what to install', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  // only what the test itself needs
  for (const name of ['tauri-driver', 'WebKitWebDriver']) fs.symlinkSync(execFileSync('which', [name], { encoding: 'utf8' }).trim(), path.join(dir, name));
  const app = await open(dir, { env: { PATH: dir } });
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  await app.read((await app.run('return titles()'))[0]);
  const text = await app.run(`${TOOLS} key('KeyS'); return (await until(() => $$('[role=status], [role=alert], .toast').find((one) => one.textContent.includes('espeak-ng')))).textContent;`);
  assert.match(text, /install speech-dispatcher or espeak-ng/);
});
