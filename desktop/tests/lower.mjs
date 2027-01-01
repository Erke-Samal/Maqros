// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/lower.mjs, a finger that goes down closes a page with "Back", and the former page lies under it.
// SHOTS=folder keeps pictures of the moving pages
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const TOOLS = `
  const touch = (on, type, y) => { const e = new Event(type, { bubbles: true, cancelable: true }); e.touches = type === 'touchend' ? [] : [{ clientX: 150, clientY: y }]; on.dispatchEvent(e); return e; };
  const pull = async (name, till) => { const on = await until(() => $(name)); touch(on, 'touchstart', 100); for (let y = 100; y <= till; y += 20) { touch(on, 'touchmove', y); await sleep(16); } await sleep(150); return on; };
  const drop = (on) => touch(on, 'touchend');
  // how solid the real page is in the first frame without the layer, 1 = it does not blink
  const solid = async () => { while (!$('.under')) await new Promise(requestAnimationFrame); while ($('.under')) await new Promise(requestAnimationFrame); return Number(getComputedStyle($('#root main > section')).opacity); };
  const isStill = () => !$('.lowering') && !$('.under') && !document.documentElement.className.includes('covered');
`;

test('pages with Back go down by a finger', { timeout: 100000 }, async (t) => {
  const app = await open(tempDir(t));
  const run = (js, ...args) => app.run(TOOLS + js, ...args);
  const shot = (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, `${name}.png`));
  await app.add(path.join(samples, 'alice-in-wonderland.epub'), path.join(samples, 'time-machine.fb2'));
  await app.resize(400, 860);
  await run(`await until(() => $('.library-showcase') && $('.bottom-tabs')); await sleep(300);`); // a link of the wide page would be pressed after it has gone

  // the page of a book, the tabs stay in their place
  await run(`await click('a[href^="/book/"]'); await until(() => $('.book-page .book-top')); await until(() => !$('.flying')); await pull('.book-page h1', 350);`);
  const book = await run(`return { under: $('.under .shelf-grid').getBoundingClientRect().height, top: $('.lowering').getBoundingClientRect().top, cover: getComputedStyle($('.lowering .book-cover .cover')).visibility, same: Math.abs($('.lowering h1').getBoundingClientRect().left - $('#root .book-page h1').getBoundingClientRect().left), tab: Boolean(document.elementFromPoint(200, innerHeight - 40).closest('#root .bottom-tabs')) };`);
  await shot('book');
  assert.ok(book.under > 100 && book.top > 200, JSON.stringify(book));
  assert.ok(book.same < 1 && book.tab && book.cover === 'visible', JSON.stringify(book));
  assert.equal(await run(`const first = solid(); drop($('#root .book-page h1')); return await first`), 1);
  await run(`await until(() => $('#root .shelf-grid') && isStill());`);
  assert.equal(await run('return location.pathname'), '/library');

  // a short pull leaves the page where it was
  await run(`await click('a[href^="/book/"]'); await until(() => $('.book-page .book-top')); await until(() => !$('.flying')); drop(await pull('.book-page h1', 140)); await until(isStill);`);
  // a phone starts to scroll by itself if the first small move is not taken, and the finger is lost then
  assert.deepEqual(await run(`const on = $('.book-page h1'); const first = (y) => { touch(on, 'touchstart', 100); const e = touch(on, 'touchmove', y); drop(on); return e.defaultPrevented; }; return [first(104), first(96)]`), [true, false]);
  assert.equal(await run(`return getComputedStyle($('.book-page')).visibility + location.pathname.slice(0, 6)`), 'visible/book/');

  // one part of the settings over their list. the list itself has nothing under it
  await run(`await click('.bottom-tabs [href="/library"]'); await until(() => $('#root .shelf-grid')); location.hash = ''; await sleep(100);`);
  await run(`history.pushState({ idx: (history.state?.idx ?? 0) + 1 }, '', '/settings'); dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    await click('main a[href*="tab=reading"]'); await until(() => $('main [data-back]')); await sleep(200); await pull('main h1', 350);`);
  await shot('settings');
  assert.ok(await run(`return Boolean($('.under a[href*="tab=reading"]'))`));
  await run(`drop($('#root main h1')); await until(() => $('#root main a[href*="tab=reading"]') && isStill());`);
  await run(`drop(await pull('main h1', 350)); await sleep(200);`);
  assert.equal(await run('return location.pathname + location.search'), '/settings');

  // an open book stays: a finger on its bar turns nothing and closes nothing
  await run(`await click('.bottom-tabs [href="/library"]'); await until(() => $('#root .shelf-grid'));`);
  await run(`await click('#root a[href^="/read/"]'); await until(() => $('.reader .float-menu') && $('foliate-view')?.lastLocation);`);
  await run(`await sleep(500); drop(await pull('.reader-bar', 450)); await sleep(500);`);
  const reader = await run(`return { top: $('.reader').getBoundingClientRect().top, still: isStill(), at: location.pathname.slice(0, 6) };`);
  assert.deepEqual(reader, { top: 0, still: true, at: '/read/' });

  // the handle of a sheet stays over the list that goes under it
  await run(`$('.reader-bar [data-back]').click(); await until(() => $('#root .shelf-grid') && isStill()); await sleep(300); await click('.page-header [aria-label="View"]'); await sleep(500);`);
  const sheet = await run(`const one = $('.popover:not([hidden])'); one.scrollTop = 130; await sleep(200); const box = one.getBoundingClientRect(); return { scrolled: one.scrollTop, handle: document.elementFromPoint(box.left + box.width / 2, box.top + 10) === one };`);
  await shot('sheet');
  assert.deepEqual(sheet, { scrolled: 130, handle: true });
  await app.close();
});
