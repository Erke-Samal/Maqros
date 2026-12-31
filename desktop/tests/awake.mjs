// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/awake.mjs, the screen stays on over a book, and the volume buttons of a phone turn its pages
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

test('the screen does not go out over a book', { timeout: 100000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[0]));
  const [title] = await app.run(`return titles()`);
  // the real lock of the engine, I only look at it. without window.kept the engine forgets my change
  // 9.5 minutes go by in 2 seconds, then the note counts the last half a minute with a clock that I move
  await app.run(`window.kept = navigator.wakeLock; const later = window.setTimeout.bind(window);
    window.setTimeout = (what, ms, ...rest) => later(what, ms === 570000 ? 2000 : ms, ...rest);
    const now = Date.now.bind(Date); window.ahead = 0; Date.now = () => now() + window.ahead;
    const ask = navigator.wakeLock.request.bind(navigator.wakeLock); window.locks = [];
    navigator.wakeLock.request = async (type) => { const lock = await ask(type); window.locks.push(lock); return lock; };`);
  const held = () => app.run(`await sleep(300); return window.locks.filter((lock) => !lock.released).length`);

  assert.equal(await held(), 0);
  await app.read(title);
  await app.press('.reader-stage');
  assert.equal(await held(), 1);
  await app.run(`await view().next(); await view().next()`);
  assert.equal(await held(), 1); // not one more for every page
  // the note comes first, and its button keeps the screen on
  await app.run(`await until(() => $('.awake-note'), 5000)`);
  assert.equal(await held(), 1);
  await app.run(`$$('.awake-note button')[0].click(); await until(() => !$('.awake-note'))`);
  assert.equal(await held(), 1);
  await app.run(`await until(() => $('.awake-note'), 5000); window.ahead += 31000; await until(() => !$('.awake-note'), 4000)`);
  assert.equal(await held(), 0); // the book was put aside
  await app.run(`await view().next()`);
  assert.equal(await held(), 1);
  await app.toShelf();
  assert.equal(await held(), 0);

  // switched off in the settings
  await app.run(`await click('a[href="/settings"]'); await tab('Reading');
    (await until(() => $$('.switch').find((one) => one.textContent.includes('The screen does not go out')))).querySelector('input').click();
    if ($$('.switch').some((one) => one.textContent.includes('volume buttons'))) throw new Error('a computer has no such setting');
    await click('a[href="/library"]');`);
  await app.read(title);
  await app.press('.reader-stage');
  assert.equal(await held(), 0);
});

test('the volume buttons turn pages', { timeout: 100000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[0]));
  const [title] = await app.run(`return titles()`);
  const VOLUME = `const press = async (detail) => { window.dispatchEvent(new CustomEvent('maqros-volume', { detail })); await sleep(700); return view().lastLocation.cfi; };`; // as MainActivity.kt does
  await app.run(`localStorage.setItem('reader-habits', JSON.stringify({ volume: true }))`);
  await app.toShelf();
  await app.run(`await click('a[href="/settings"]'); await until(() => $('.settings')); await click('a[href="/library"]');`);
  await app.read(title);
  const [start, next, back, waits] = await app.run(`${VOLUME} await view().goTo(3); await sleep(500); const start = view().lastLocation.cfi;
    const places = [start, await press(1), await press(-1)]; await click('.reader-bar [aria-label="More"]'); await until(() => $('.popover-menu')); return [...places, await press(1)];`);
  assert.notEqual(next, start);
  assert.equal(back, start);
  assert.equal(waits, start); // a window is open over the page
});
