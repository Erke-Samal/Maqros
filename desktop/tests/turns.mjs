// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/turns.mjs, how pages are turned and how a book opens
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { open, samples, tempDir } from './page.mjs';

const shots = process.env.SHOTS;

async function start(t) {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  await app.run(`await sleep(400); (await until(() => bookLink(() => true))).click(); await until(() => $('.opening-board'));`);
  const place = () => app.run(`return view().lastLocation.fraction`);
  const press = (key) => app.run(`$('.reader').dispatchEvent(new KeyboardEvent('keydown', { key: arguments[0], code: arguments[0], bubbles: true })); await sleep(700);`, key);
  const isOpen = () => app.run(`await until(() => !$('.opening') && view()?.lastLocation); await sleep(300);`);
  // the settings of the reader are read when the book opens
  const set = async (habits) => {
    await app.run(`localStorage.setItem('reader-habits', JSON.stringify({ ...JSON.parse(localStorage.getItem('reader-habits') ?? '{}'), ...arguments[0] })); setTimeout(() => location.reload(), 50);`, habits);
    await sleep(600);
    await app.run(`await until(() => view()?.lastLocation); await sleep(700);`);
  };
  return { app, place, press, isOpen, set };
}

test('a book opens like a book', { timeout: 60000 }, async (t) => {
  const { app, isOpen } = await start(t);
  // the opening book, stopped in the middle
  await app.run(`await sleep(30);
    for (const one of $('.opening').getAnimations({ subtree: true })) { one.pause(); one.currentTime = one.effect.getComputedTiming().duration * 0.45; }`);
  if (shots) await app.screenshot(path.join(shots, 'opening.png'));
  const turned = await app.run(`const box = $('.opening-board'); return [getComputedStyle(box).transform.startsWith('matrix3d'), $$('.opening-leaf').length]`);
  assert.deepEqual(turned, [true, 2]);
  await app.run(`for (const one of $('.opening').getAnimations({ subtree: true })) one.play();`);
  await isOpen();
});

// every way is a test of its own: node --test --test-name-pattern='to the side' and 'up and down' can run at the same time
for (const [way, name] of [['side', 'to the side'], ['up', 'up and down']]) {
  test(`pages turn ${name}`, { timeout: 60000 }, async (t) => {
    const { app, place, press, isOpen, set } = await start(t);
    await isOpen();
    await press('PageDown');
    await press('PageDown');
    for (const pages of ['slide', 'leaf', 'over', 'fade', 'none']) {
      await set({ pages, way });
      const from = await place();
      const pictured = pages !== 'none' && !(pages === 'slide' && way === 'side');
      const seen = await app.run(`document.body.focus(); $('.reader').dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', code: 'PageDown', bubbles: true }));
        if (!arguments[0]) { await sleep(700); return $('[data-turning]') ? 'a picture' : 'no picture'; }
        const root = document.documentElement;
        const pictures = await until(() => { const list = document.getAnimations().filter((one) => one.effect?.pseudoElement?.includes('(page)') && one.animationName?.startsWith('turn-')); return root.dataset.turning && list.length ? list : null; });
        for (const one of pictures) { one.pause(); one.currentTime = one.effect.getComputedTiming().duration * 0.45; }
        window.pictures = pictures; return [root.dataset.turning, root.dataset.turnWay].join(' ');`, pictured);
      assert.equal(seen, pictured ? `${pages} ${way === 'up' ? 'up' : 'left'}` : 'no picture');
      if (pictured && shots) await app.screenshot(path.join(shots, `turn-${pages}-${way}.png`));
      if (pictured) await app.run(`for (const one of window.pictures) one.play(); await until(() => !document.documentElement.dataset.turning); await sleep(100);`);
      assert.ok(await place() > from, `${pages} ${way}`);
      await press('PageUp');
      assert.equal(await place(), from, `${pages} ${way} back`);
    }
  });
}

test('a held key does not wait for pictures', { timeout: 60000 }, async (t) => {
  const { app, place, isOpen, set } = await start(t);
  await isOpen();
  await set({ pages: 'leaf' });
  const from = await place();
  await app.run(`for (let i = 0; i < 6; i += 1) { $('.reader').dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', code: 'PageDown', bubbles: true })); await sleep(60); } await sleep(800);`);
  assert.ok(await place() > from);
  assert.equal(await app.run(`return document.documentElement.dataset.turning ?? ''`), '');
});
