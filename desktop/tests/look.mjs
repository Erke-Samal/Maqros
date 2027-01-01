// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/look.mjs, after `npm run build:app` and `cargo build -p maqros --features tauri/custom-protocol`
// the layouts of the library and of an open book, on a computer and in a narrow window
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { BOOKS, open, samples, tempDir } from './page.mjs';

const PHONE = [400, 860];
const shot = (app, name) => process.env.SHOTS && app.run('await sleep(500)').then(() => app.screenshot(path.join(process.env.SHOTS, `${name}.png`)));

// some books are open, one is read to the end and the next one of its series is waiting
async function library(t) {
  const app = await open(tempDir(t));
  await app.add(...BOOKS.map((name) => path.join(samples, name)));
  await app.run(`const books = await core('books'); const id = (part) => books.find((book) => book.title.includes(part)).id;
    for (const [part, progress] of [['Calculus', 0.2], ['Machine', 0.6], ['Adventures of Sherlock', 0.35]]) await core('save_progress', { id: id(part), position: 'here', progress });`);
  return app;
}
const covered = `await sleep(300); return $$('.shelf-body .book .cover').every((one) => one.offsetWidth > 20)`; // WebKit can lose them when the layout of the page changes
const look = (app, change) => app.run(`window.old = true; localStorage.setItem('look', JSON.stringify({ ...JSON.parse(localStorage.getItem('look')), ...arguments[0] })); history.replaceState(null, '', '/library'); setTimeout(() => location.reload(), 50);`, change)
  .then(() => sleep(400)).then(() => app.run(`await until(() => !window.old && $('.library') && $('.book-link, .book-row'));`));

test('the library: calm, showcase, catalog', { timeout: 90000 }, async (t) => {
  const app = await library(t);
  await look(app, {});
  assert.equal(await app.run(`return $$('.now-book').length`), 3);
  await shot(app, 'calm');
  await app.run(`type($('input[type=search]'), 'time mach'); await until(() => titles().length === 1 && !$('.now')); type($('input[type=search]'), ''); await until(() => $('.now'));`);

  // the side panel is hidden and called over the page
  await app.run(`await click('.side-hide'); await until(() => $('.app-free') && getComputedStyle($('.sidebar')).visibility === 'hidden');`);
  assert.ok(await app.run(covered), 'the covers are lost without the panel');
  await shot(app, 'calm-no-panel');
  await app.run(`await click('.side-open'); await until(() => getComputedStyle($('.sidebar')).visibility === 'visible');`);
  await shot(app, 'calm-panel-over');
  await app.run(`await click('.side-hide'); await until(() => !$('.app-free'));`);

  await look(app, { hide: ['names', 'now', 'side'] });
  assert.equal(await app.run(`return $$('.now-book').length`), 0);
  await shot(app, 'calm-only-books');

  await look(app, { shelfLook: 'showcase', hide: ['names'] });
  assert.equal(await app.run(`return $$('.case-card').length`), 3);
  await shot(app, 'showcase');
  // all the books stand below the cards, so the page is not empty there
  const wall = await app.run(`return { covers: $$('.case-all li').length, filled: $('.case-all ul').getBoundingClientRect().height > 100 }`);
  assert.deepEqual(wall, { covers: BOOKS.length, filled: true });
  await app.run(`await click('.case-all h2 a'); await until(() => titles().length === 6);`);
  await shot(app, 'showcase-all');

  // the glass themes have a wider side panel, and its column must go away together with it
  for (const change of [{ shelfLook: 'showcase' }, { shelfLook: 'calm', hide: ['side'] }]) for (const theme of ['paper', 'aurora']) {
    await look(app, { theme, ...change });
    const columns = await app.run(`return getComputedStyle($('.app-free')).gridTemplateColumns.split(' ').length`);
    assert.equal(columns, 1, `${theme}, ${change.shelfLook}: an empty column stays`);
  }

  await look(app, { theme: 'paper', shelfLook: 'catalog', hide: ['names'] });
  await app.run(`$$('.book-row').find((row) => row.textContent.includes('Machine')).click(); await until(() => $('.book-panel h2').textContent.includes('Machine'));`);
  await shot(app, 'catalog');
  await app.run(`await click('.table-head .col-title'); await until(() => $('.table-head [aria-pressed=true]')); const all = titles(); if (all[0] > all.at(-1)) throw new Error(all.join());`);
  await app.run(`await click('.page-icons [aria-label="More"]'); await click('[aria-label="Select"]'); await until(() => $('.picked-bar') && !$('.book-panel')); await click('.book-row'); await until(() => $('.table-mark.on'));`);
  await shot(app, 'catalog-select');
  for (const [name, change] of [['eink', { eink: true }], ['glass', { theme: 'glass', mode: 'dark' }], ['night', { theme: 'night', mode: 'dark' }]]) {
    for (const shelfLook of ['calm', 'showcase', 'catalog']) if (process.env.SHOTS) {
      await look(app, { eink: false, theme: 'paper', mode: 'light', ...change, shelfLook });
      await shot(app, `${name}-${shelfLook}`);
    }
  }
});

test('the library in a narrow window', { timeout: 90000 }, async (t) => {
  const app = await library(t);
  await look(app, { shelfLook: 'calm' });
  for (const size of [PHONE, [1280, 860], PHONE]) {
    await app.resize(...size);
    await app.run(`await until(() => Math.abs(innerWidth - arguments[0]) < 60)`, size[0]);
    assert.ok(await app.run(covered), `the covers are lost at ${size[0]}`);
  }
  for (const shelfLook of ['auto', 'calm', 'catalog']) {
    await look(app, { shelfLook });
    assert.equal(await app.run(`return Boolean($('.showcase'))`), shelfLook === 'auto');
    assert.ok(await app.run(`return document.documentElement.scrollWidth <= innerWidth`), shelfLook);
    await shot(app, `phone-${shelfLook}`);
  }
});

// one wide row makes the whole page wide, and then the tabs at the bottom are out of sight on a phone
test('no page is wider than a phone', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.resize(...PHONE);
  await app.run(`await until(() => Math.abs(innerWidth - arguments[0]) < 60)`, PHONE[0]);
  for (const [address, part] of [['/library', '.welcome'], ['/notes', '.filters'], ['/words', 'h1'], ['/settings', '.settings']]) {
    const [right, width] = await app.run(`history.pushState(null, '', arguments[0]); dispatchEvent(new PopStateEvent('popstate')); await until(() => $(arguments[1])); await sleep(300);
      return [Math.max(document.documentElement.scrollWidth, ...$$('.filters > *, .welcome > *').map((one) => one.getBoundingClientRect().right)), innerWidth];`, address, part);
    assert.ok(right <= width, `${address}: ${right} of ${width}`);
  }
  // the fields of an own theme stay inside of their card
  const out = await app.run(`history.pushState(null, '', '/settings?tab=look'); dispatchEvent(new PopStateEvent('popstate')); (await until(() => byText('.settings button', 'Make my own theme from this one'))).click();
    const card = await until(() => $('.theme-editor')); await sleep(300); const edge = card.getBoundingClientRect().right;
    return [...card.querySelectorAll('input, button, p')].map((one) => one.getBoundingClientRect().right - edge).filter((more) => more > 0);`);
  assert.deepEqual(out, []);
  await app.run(`history.pushState(null, '', '/library'); dispatchEvent(new PopStateEvent('popstate')); await until(() => $('.welcome'));`);
  await shot(app, 'phone-welcome');
});

// Russian and Kazakh words are longer, the lists have long titles, and some people need big letters
test('no page is wider than a phone in any language', { timeout: 90000 }, async (t) => {
  const app = await library(t);
  await app.resize(...PHONE);
  await app.run(`await until(() => Math.abs(innerWidth - arguments[0]) < 60);
    const { id } = (await core('books')).find((book) => book.title.includes('Calculus')); await core('add_time', { bookId: id, seconds: 100, day: new Date().toLocaleDateString('sv') });`, PHONE[0]);
  for (const [language, size] of [['en', 100], ['ru', 100], ['kk', 100], ['en', 130], ['ru', 130]]) {
    await app.run(`window.old = true; localStorage.setItem('language', arguments[0]); localStorage.setItem('look', JSON.stringify({ ...JSON.parse(localStorage.getItem('look')), size: arguments[1] })); setTimeout(() => location.reload(), 50);`, language, size);
    await sleep(400);
    await app.run(`await until(() => !window.old && $('main h1'));`);
    for (const [address, part] of [['/stats', '.stats'], ['/settings?tab=look', '.settings'], ['/settings?tab=reading', '.settings'], ['/settings?tab=languages', '.settings'], ['/settings?tab=books', '.settings'], ['/notes', '.filters'], ['/words', 'h1'], ['/catalogs', 'h1']]) {
      const wide = await app.run(`history.pushState(null, '', arguments[0]); dispatchEvent(new PopStateEvent('popstate')); await until(() => $(arguments[1])); await sleep(300);
        const scrolls = (one) => { for (let up = one.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowX !== 'visible') return true; };
        return $$('main *').filter((one) => one.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !scrolls(one)).map((one) => one.localName + '.' + one.className);`, address, part);
      assert.deepEqual(wide, [], `${language} ${size}% ${address}`);
    }
  }
});

const shown = `Math.min(...[$('header.reader-bar'), $('header.reader-bar .bar-tools')].map((one) => Number(getComputedStyle(one).opacity)))`;
for (const [size, layouts] of [['wide', ['empty', 'floating', 'desk']], ['phone', ['floating', 'empty', 'desk']]]) {
  test(`an open book: ${size}`, { timeout: 90000 }, async (t) => {
    const app = await library(t);
    if (size === 'phone') await app.resize(...PHONE);
    for (const pageLook of layouts) {
      await look(app, { pageLook: pageLook === layouts[0] ? 'auto' : pageLook });
      await app.run(`const { id } = (await core('books')).find((book) => book.title.includes('Alice') && !book.title.includes('llustr'));
        history.pushState(null, '', '/read/' + id); dispatchEvent(new PopStateEvent('popstate')); await until(() => view()?.lastLocation && $('[aria-label="Bookmark this page"]:not(:disabled)'), 20000);`);
      assert.ok(await app.run(`return Boolean($('.reader-${pageLook}'))`), pageLook);
      await app.run(`view().goToFraction(0.3); await sleep(700);`);
      const range = `view().lastLocation.range.toString()`;
      if (pageLook !== 'desk') {
        await app.run(`await until(() => ${shown} === 0)`);
        await shot(app, `${size}-${pageLook}-page`);
        // a click on the page calls the bars, and the text stays where it is
        const before = await app.run(`return ${range}`);
        await app.run(`const { doc } = view().renderer.getContents()[0]; const p = doc.querySelector('p');
          p.dispatchEvent(new PointerEvent('click', { bubbles: true, detail: 1, pointerType: 'mouse', view: doc.defaultView })); await until(() => ${shown} === 1);`);
        assert.equal(await app.run(`return ${range}`), before);
        await shot(app, `${size}-${pageLook}-bars`);
        if (pageLook === 'floating') {
          await app.run(`await click('.float-menu'); await until(() => $('.popover-menu input[type=range]'));`);
          await shot(app, `${size}-floating-menu`);
          await app.run(`await click('.float-menu'); await until(() => !$('.popover-menu'));`);
          // nobody touches anything: only the page stays, the menu too goes away
          await app.run(`await until(() => ${shown} === 0 && getComputedStyle($('.float-menu')).opacity === '0' && getComputedStyle($('.float-menu')).pointerEvents === 'none', 7000);`);
          await shot(app, `${size}-floating-rest`);
        }
        await app.run(`await view().next(); await sleep(100); await until(() => ${shown} === 0);`);
        await app.run(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); await until(() => ${shown} === 1);`);
        await app.run(`await click('[aria-label="Text and page settings"]'); await until(() => $('.popover'));`);
        await shot(app, `${size}-${pageLook}-aa`);
      } else {
        assert.equal(await app.run(`return ${shown}`), 1);
        assert.equal(await app.run(`return Boolean($('.reader-panel'))`), size === 'wide');
        await shot(app, `${size}-desk`);
      }
    }
  });
}

// the menu of the library stays open while its looks are tried, and every press really changes the library
test('the looks of the library change from its own menu', { timeout: 90000 }, async (t) => {
  const app = await library(t);
  await look(app, {});
  await app.resize(...PHONE);
  await app.run(`await until(() => Math.abs(innerWidth - arguments[0]) < 60); await click('[aria-label=View]'); await until(() => $('.layout-card'));`, PHONE[0]);
  for (const [name, id] of [['Calm', 'calm'], ['Catalog', 'catalog'], ['Showcase', 'showcase'], ['Calm', 'calm']]) {
    await app.run(`const card = $$('.layout-card').find((one) => one.textContent.trim() === arguments[0]); card.click();
      await until(() => $('.library-' + arguments[1]) && card.isConnected && card.checkVisibility() && card.getAttribute('aria-pressed') === 'true');`, name, id);
  }
  assert.equal(await app.run(`return $$('.layout-card').some((one) => one.textContent.includes('Automatic'))`), false);
});

// the page is plain paper in every theme, only the buttons over it are of glass
test('glass buttons over a plain page', { timeout: 90000 }, async (t) => {
  const app = await library(t);
  await app.resize(...PHONE);
  for (const [theme, buttons] of [['glass', 'auto'], ['paper', 'auto'], ['paper', 'solid']]) {
    await look(app, { theme, buttons });
    const [page, blur, box] = await app.run(`const { id } = (await core('books')).find((book) => book.title.includes('Alice') && !book.title.includes('llustr'));
      history.pushState(null, '', '/read/' + id); dispatchEvent(new PopStateEvent('popstate')); await until(() => view()?.lastLocation, 20000); view().goToFraction(0.3); await sleep(700);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); await until(() => ${shown} === 1);
      const { doc } = view().renderer.getContents()[0]; const style = getComputedStyle($('.bar-tools'));
      return [doc.defaultView.getComputedStyle(doc.documentElement).backgroundColor, style.backdropFilter || style.webkitBackdropFilter || 'none', $('.bar-tools').getBoundingClientRect().width];`);
    assert.match(page, /^rgb\(/);
    assert.equal(blur !== 'none', buttons === 'auto', `${theme} ${buttons}: ${blur}`);
    assert.ok(box >= 88); // two buttons, the third one floats below
    await shot(app, `glass-${theme}-${buttons}`);
  }
});

test('a window comes from the side of its button and goes back there', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[0]));
  // the corner under the button stands still, and the window is painted as a whole: nothing inside it moves by itself
  const [first, last, inside] = await app.run(`$('[aria-label="View"]').click(); const popover = await until(() => $('.popover:not([hidden])'));
    const [move] = await until(() => popover.getAnimations().length && popover.getAnimations()); const at = (time) => { move.pause(); move.currentTime = time; const { right, top, width } = popover.getBoundingClientRect(); return [right, top, width]; };
    const inside = [...popover.children].some((one) => one.getAnimations().length); const all = [at(0), at(move.effect.getComputedTiming().endTime - 0.01), inside]; move.play(); return all;`);
  assert.ok(Math.abs(first[1] - last[1]) < 1 && Math.abs(first[0] - last[0]) < 8 && first[2] < last[2], `${first} and ${last}`);
  assert.equal(inside, false);
  await app.run(`await sleep(600); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await until(() => !$('.popover:not([hidden])') && !$('.ghost'));`);
});
