// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/phone.mjs, what a reader does in a narrow window: settings, an own theme, the way back, notes
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

const TOOLS = `
  const look = () => JSON.parse(localStorage.getItem('look'));
  const theme = () => getComputedStyle(document.documentElement).getPropertyValue('--window').trim();
  const go = (address) => { history.pushState({ idx: (history.state?.idx ?? 0) + 1 }, '', address); dispatchEvent(new PopStateEvent('popstate', { state: history.state })); };
  const section = async (name) => { (await until(() => $$('.settings-list a').find((row) => row.textContent.includes(name)))).click(); await until(() => !$('.settings-list')); };
`;

async function narrow(t) {
  const app = await open(tempDir(t));
  await app.resize(400, 860);
  await app.run(`await until(() => innerWidth < 500)`);
  return { ...app, run: (js, ...args) => app.run(TOOLS + js, ...args) };
}

test('settings are a list, the way back goes one step, a deleted theme gives the last one back', { timeout: 90000 }, async (t) => {
  const { run } = await narrow(t);
  await run(`go('/words'); await until(() => location.pathname === '/words' && $('h1')); go('/settings'); await until(() => $('.settings-list'));`);
  const rows = await run(`return $$('.settings-list a').map((row) => row.textContent)`);
  assert.ok(rows.length >= 4, rows.join());

  await run(`await section('Look'); (await until(() => byText('.settings .segmented button', 'Dark'))).click(); (await until(() => byText('.theme-card', 'Forest'))).click(); await until(() => theme() === '#101a15');`);
  const before = await run(`return [look().theme, theme()]`);
  // two quick presses while one theme melts into another: the first one is not forgotten
  await run(`const card = (name) => $$('.theme-card').find((one) => one.textContent.includes(name));
    card('Strict').click(); await 0; byText('.settings button', 'Make my own theme from this one').click(); await sleep(600);
    if (look().themeBefore !== 'strict' || look().own[0].bg !== '#1c1c1f' || look().own[0].other.bg !== '#ffffff') throw new Error('the last theme is lost ' + JSON.stringify(look()));
    byText('.theme-editor button', 'Delete the theme').click(); await until(() => !look().own.length); await sleep(600);
    if (look().theme !== 'strict' || theme() !== '#1c1c1f') throw new Error('not strict: ' + look().theme + theme());
    card('Forest').click(); await until(() => theme() === '#101a15');`);
  await run(`(await until(() => byText('.settings button', 'Make my own theme from this one'))).click(); await until(() => $('.theme-editor'));
    const bg = $('.theme-editor input[type=color]'); type(bg, '#203040'); await until(() => look().own[0].bg === '#203040');`);
  const own = await run(`return [look().theme, theme(), look().own.length]`);
  assert.notEqual(own[0], before[0]);
  await run(`byText('.theme-editor button', 'Delete the theme').click(); await until(() => !look().own.length);`);
  assert.deepEqual(await run(`await sleep(600); return [look().theme, theme()]`), before);
  await run(`(await until(() => byText('button', 'Undo'))).click(); await until(() => look().own.length === 1);`);
  assert.deepEqual(await run(`await sleep(100); return [look().theme, theme(), look().own.length]`), own);

  // section -> list -> the page before the settings
  await run(`$('a[data-back]').click(); await until(() => $('.settings-list')); history.back(); await until(() => location.pathname === '/words');`);
});

test('from the notes to a book, to its settings and back', { timeout: 90000 }, async (t) => {
  const app = await narrow(t);
  await app.add(path.join(samples, BOOKS[0]), path.join(samples, BOOKS[1]));
  const books = await app.run(`const books = await core('books'); return books.map(({ id, title }) => ({ id, title }))`);
  // a search is there again after a book
  await app.run(`go('/library/all'); type(await until(() => $('input[type=search]')), 'alice'); await until(() => titles().length === 1 && location.search.includes('q=alice'));
    $('.book-info').click(); await until(() => $('.book-top')); $('a[data-back]').click(); await until(() => $('input[type=search]')?.value === 'alice' && titles().length === 1);
    type($('input[type=search]'), ''); await until(() => titles().length === 2 && !location.search);`);
  await app.run(`for (const [i, { id }] of arguments[0].entries()) for (let n = 0; n < 60; n += 1) await core('add_note', { note: { ebookId: id, kind: 'highlight', quote: 'Quote ' + i + ' ' + n + ' word'.repeat(n === 59 ? 100 : 1), chapter: 'Chapter ' + (n % 3), position: 'epubcfi(/6/' + (8 + (n % 3) * 2) + '!/4/2)', color: n % 2 ? 'green' : 'yellow' } });`, books);
  await app.run(`go('/notes'); await until(() => $$('.note').length && $('.quote-cut'));`); // the list from before comes first, then the new one
  const list = await app.run(`return { drawn: $$('.note').length, groups: $$('.note-group').length, cut: $$('.quote-cut').length }`);
  assert.ok(list.drawn < 120, `${list.drawn} notes are drawn at once`);
  assert.equal(list.cut, 1);
  await app.run(`byText('.quote-more', 'Show all').click(); await until(() => !$('.quote-cut'));
    byText('button', 'Fold all').click(); await until(() => !$('.note') && $$('.note-group').length === 2);
    $('.note-group h2 button').click(); await until(() => $('.note'));
    for (let i = 0; i < 6; i += 1) { scrollTo(0, 1e6); await sleep(150); } await until(() => $$('.note').length === 60);`);
  await app.run(`await click('[aria-label="Order and filter"]'); const [sort, group] = $$('.popover:not([hidden]) select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(group, 'chapter'); group.dispatchEvent(new Event('change', { bubbles: true })); await until(() => JSON.parse(localStorage.getItem('notes-list')).group === 'chapter');
    $('.popover:not([hidden]) .dots button').click(); await until(() => $$('.note-group h2 small').reduce((sum, one) => sum + Number(one.textContent), 0) <= 60);
    await click('[aria-label="Order and filter"]');`);

  await app.run(`(await until(() => byText('.note button', 'Go to page'))).click(); await until(() => $('.reader input[type=range]:not(:disabled)') || view()?.lastLocation); await sleep(400);`);
  await app.run(`const id = location.pathname.split('/')[2]; go('/book/' + id); await until(() => $('.book-top')); $('a[data-back]').click(); await until(() => $('.reader') && view()?.lastLocation); await sleep(300);
    $('.reader-bar [data-back]').click(); await until(() => location.pathname === '/notes' && $('.note'));`);
});

test('a scrolled book goes on from chapter to chapter and keeps its place', { timeout: 90000 }, async (t) => {
  const app = await narrow(t);
  await app.add(path.join(samples, BOOKS[0]));
  const [title] = await app.run(`go('/library/all'); await until(() => titles().length); return titles()`);
  await app.run(`localStorage.setItem('reader', JSON.stringify({ flow: 'scrolled' }))`);
  await app.run(`(await until(() => bookLink((name) => name === arguments[0]))).click(); await until(() => view()?.lastLocation && view().renderer.scrolled); await view().goTo(5); await sleep(600);`, title);
  const seen = await app.run(`const { renderer } = view(); const seen = []; const pages = [];
    for (let i = 0; i < 24; i += 1) { await view().next(); await sleep(150); seen.push(view().lastLocation.section.current); pages.push(view().lastLocation.fraction); }
    return { seen, pages };`);
  assert.ok(seen.seen.at(-1) >= 7, `stopped at ${seen.seen}`);
  seen.pages.reduce((last, now) => { assert.ok(now >= last, 'it went back'); return now; });
  const kept = await app.run(`const { fraction } = view().lastLocation; const id = location.pathname; await sleep(700); $('.reader-bar [data-back]').click(); await until(() => $('.library')); await sleep(500);
    (await until(() => $('.book-link, .now-book a'))).click(); await until(() => view()?.lastLocation && view().renderer.scrolled); await sleep(900); return [fraction, view().lastLocation.fraction];`);
  assert.ok(Math.abs(kept[0] - kept[1]) < 0.01, `was at ${kept[0]}, opened at ${kept[1]}`);
});

test('the pages and the scroll begin with the same words', { timeout: 60000 }, async (t) => {
  const app = await narrow(t);
  await app.add(path.join(samples, BOOKS[0]));
  const [title] = await app.run(`go('/library/all'); await until(() => titles().length); return titles()`);
  const out = await app.run(`(await until(() => bookLink((name) => name === arguments[0]))).click(); await until(() => view()?.lastLocation); await sleep(600);
    const words = () => view().lastLocation.range.toString().replace(/[\\u00ad\\s]+/g, '');
    const layout = async (name) => { $('[aria-label="Text and page settings"]').click(); await until(() => $('.popover')); await sleep(300); byText('.popover button', 'Customize')?.click(); (await until(() => byText('.popover button', name))).click(); await sleep(900); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); await sleep(500); };
    const out = [];
    for (const place of [0.2, 0.537, 0.71]) {
      await view().goToFraction(place); await sleep(500); const page = words().slice(0, 25);
      await layout('Scroll'); const inScroll = words().includes(page);
      await view().next(); await sleep(400); const line = words().slice(0, 25);
      await layout('Pages'); out.push([inScroll, words().includes(line)]);
    }
    return out;`, title);
  assert.deepEqual(out, [[true, true], [true, true], [true, true]]);
});

test('a deleted word comes back, a picture that is dragged inside of the page is not a new book', { timeout: 60000 }, async (t) => {
  const app = await narrow(t);
  await app.add(path.join(samples, BOOKS[0]));
  await app.run(`const [{ id }] = await core('books'); await core('add_word', { word: { ebookId: id, word: 'rabbit', translation: 'кролик', sentence: 'A white rabbit.', position: 'epubcfi(/6/8!/4/2)', lang: 'en' } });
    go('/words'); await until(() => $('.word')); $('.word [aria-label^="Delete"]').click(); await until(() => !$('.word')); (await until(() => byText('button', 'Undo'))).click(); await until(() => $('.word'));
    if ((await core('words')).length !== 1) throw new Error('the word is lost');`);
  const seen = await app.run(`go('/library/all'); await until(() => titles().length === 1);
    const over = (add) => { const data = new DataTransfer(); add(data); const event = new DragEvent('dragover', { bubbles: true, cancelable: true }); Object.defineProperty(event, 'dataTransfer', { value: data }); $('.library .book-link, .library img').dispatchEvent(event); };
    over((data) => data.setData('text/uri-list', 'http://a')); await sleep(200); const inside = Boolean($('.drop-hint'));
    over((data) => data.items.add(new File(['a'], 'a.epub'))); await sleep(200); return [inside, Boolean($('.drop-hint'))];`);
  assert.deepEqual(seen, [false, true]);
});

test('a button goes down under the finger, and a held link is not pulled out of the page', { timeout: 60000 }, async (t) => {
  const app = await narrow(t);
  await app.add(path.join(samples, BOOKS[0]));
  const press = `const touch = (kind, dy = 0) => { const { left, top, width, height } = button.getBoundingClientRect(); button.dispatchEvent(new PointerEvent(kind, { bubbles: true, isPrimary: true, pointerType: 'touch', clientX: left + width / 2, clientY: top + height / 2 + dy })); };
    const size = () => Number(getComputedStyle(button).scale === 'none' ? 1 : getComputedStyle(button).scale);`;
  const seen = await app.run(`go('/library/all'); const button = await until(() => $('.library .btn, .page-icons button')); ${press}
    touch('pointerdown'); await sleep(250); const down = size(); touch('pointerup'); await sleep(900); const after = [size(), button.hasAttribute('data-press')];
    touch('pointerdown'); touch('pointermove', 30); await sleep(200); const scrolled = button.hasAttribute('data-press'); touch('pointerup');
    return { down, after, scrolled };`);
  assert.ok(seen.down < 0.99 && seen.down > 0.85, `${seen.down}`);
  assert.deepEqual([seen.after, seen.scrolled], [[1, false], false]);
  const pulled = await app.run(`return ['.library .book-link', '.library .book-link img', 'nav a'].map((name) => { const event = new DragEvent('dragstart', { bubbles: true, cancelable: true }); ($(name) ?? $('.library a')).dispatchEvent(event); return event.defaultPrevented; })`);
  assert.deepEqual(pulled, [true, true, true]);
  // without animations it does not jump
  const still = await app.run(`document.documentElement.setAttribute('data-still', ''); const button = $('.library .btn, .page-icons button'); ${press} touch('pointerdown'); await sleep(200); const on = button.dataset.press; const now = size(); touch('pointerup'); return [on, now];`);
  assert.deepEqual(still, ['on', 1]);
});

test('a held button tells what it does and is not pressed, a bookmark is taken back', { timeout: 90000 }, async (t) => {
  const app = await narrow(t);
  await app.add(path.join(samples, BOOKS[0]));
  const id = await app.run(`return (await core('books'))[0].id`);
  await app.run(`go('/read/' + arguments[0]); await until(() => view()?.lastLocation); await sleep(500);
    window.touch = (button, kind) => { const { left, top, width, height } = button.getBoundingClientRect(); button.dispatchEvent(new PointerEvent(kind, { bubbles: true, isPrimary: true, pointerType: 'touch', clientX: left + width / 2, clientY: top + height / 2 })); };`, id);
  const hint = await app.run(`const button = $('.reader [aria-label="Text and page settings"]'); touch(button, 'pointerdown'); const shown = await until(() => $('.hint')); const text = shown.textContent;
    const { left, right } = shown.getBoundingClientRect(); touch(button, 'pointerup'); button.click(); await sleep(300); return { text, inside: left >= 0 && right <= innerWidth, opened: Boolean($('.reader .popover')) }`);
  assert.match(hint.text, /Text and page settings.+letters/);
  assert.deepEqual([hint.inside, hint.opened], [true, false]);
  // over a book it has the colors of the paper, and the way back is called by its whole name
  const back = await app.run(`view().goToFraction(0.5); const button = await until(() => $('.float-return')); await sleep(300); touch(button, 'pointerdown'); const shown = await until(() => /before the jump/.test($('.hint strong')?.textContent) && $('.hint'));
    const color = (one) => getComputedStyle(one).getPropertyValue('--solid').trim(); const seen = [color(shown), color($('.reader'))]; touch(button, 'pointerup'); return seen;`);
  assert.equal(back[0], back[1]);
  // under the upper left button it is a small box too, not a column down to the end of the screen
  const upper = await app.run(`const button = $('.reader [data-back]'); touch(button, 'pointerdown'); const shown = await until(() => /library/.test($('.hint strong')?.textContent) && $('.hint')); const box = shown.getBoundingClientRect(); const own = button.getBoundingClientRect(); touch(button, 'pointerup'); return { height: box.height, gap: box.top - own.bottom, left: box.left - own.left };`);
  assert.ok(upper.height < 90 && upper.gap > 0 && upper.gap < 16 && Math.abs(upper.left) <= 8, JSON.stringify(upper));
  // the next short press works again
  await app.run(`const button = $('.reader [aria-label="Text and page settings"]'); touch(button, 'pointerdown'); touch(button, 'pointerup'); button.click(); await until(() => $('.reader .popover')); button.click(); await until(() => !$('.reader .popover'));`);

  await app.run(`const mark = () => $$('.reader button').find((one) => /bookmark/i.test(one.getAttribute('aria-label') ?? '')); mark().click(); await until(() => $('.ribbon')); await until(() => byText('.toast button', 'Undo')).then((undo) => undo.click()); await until(() => !$('.ribbon'));`);
  assert.deepEqual(await app.run(`await sleep(500); return await core('notes', { bookId: null })`), []);
});

test('on a phone nothing that moves carries a wide soft shadow: it is painted again in every frame', { timeout: 60000 }, async (t) => {
  const app = await narrow(t);
  await app.add(path.join(samples, BOOKS[0]));
  // the blur of the widest shadow and how many shadows there are
  const seen = await app.run(`const shadow = (one) => { const all = getComputedStyle(one).boxShadow.split(/,(?![^(]*\\))/); return [Math.max(...all.map((part) => parseFloat(part.match(/-?[\\d.]+px/g)?.[2] ?? 0))), all.length]; };
    go('/library/all'); const cover = shadow(await until(() => $('.shelf-grid .cover-place > .cover')));
    const id = (await core('books'))[0].id; go('/read/' + id); await until(() => view()?.lastLocation); await sleep(500);
    $('.reader [aria-label="Text and page settings"]').click(); const sheet = shadow(await until(() => $('.reader .popover')));
    const board = document.createElement('div'); board.className = 'opening-board'; board.innerHTML = '<span class="cover"></span>'; document.body.append(board); const opening = shadow(board.firstChild); board.remove();
    return { cover, sheet, opening };`);
  assert.ok(seen.cover[0] <= 12 && seen.cover[1] <= 3, JSON.stringify(seen));
  assert.ok(seen.sheet[0] <= 6 && seen.opening[0] <= 6, JSON.stringify(seen));
});
