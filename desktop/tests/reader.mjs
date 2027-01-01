// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/reader.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

const NO_TEXT = ['cbz', 'djvu']; // pictures of pages. djvu has words, but not in every place of the page

test('six formats: open, turn, highlight, search, words, decks', { timeout: 120000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(...BOOKS.map((name) => path.join(samples, name)));

  for (const book of await app.run(`return core('books')`)) {
    await t.test(book.format, async (step) => {
      step.after(() => app.toShelf().catch(() => {})); // a broken format must not break the next one
      await app.read(book.title);
      const places = await app.run(`const range = $('.reader input[type=range]'); const seen = [Number(range.value)];
        for (let i = 0; i < 6; i++) { const old = range.value; await click('[aria-label="Next page"]'); await until(() => range.value !== old); seen.push(Number(range.value)); }
        return seen;`);
      assert.ok(places.every((place, i) => i === 0 || place > places[i - 1]), `goes forward: ${places}`);

      if (!NO_TEXT.includes(book.format)) {
        const word = await app.select();
        assert.ok(word, 'there is a word on the page');
        const [note] = await app.run(`await click('[aria-label="Highlight: green"]');
          return until(async () => { const notes = await core('notes', { bookId: arguments[0] }); return notes.length && notes; });`, book.id);
        assert.deepEqual([note.kind, note.quote, note.color], ['highlight', word, 'green']);
      }
      await app.toShelf();
      // an earlier page can be saved already, the last one comes a moment after the book is closed
      const saved = await app.run(`let book; const [id, place] = arguments;
        for (let i = 0; i < 40; i++) { book = await core('book', { id }); if (Math.abs(book.progress - place) < 0.001) break; await sleep(50); }
        return book.progress;`, book.id, places.at(-1));
      assert.ok(Math.abs(saved - places.at(-1)) < 0.001, `the place is saved: ${saved} and ${places.at(-1)}`);
    });
  }

  await t.test('search, a word and the decks', async () => {
    await app.read("Alice's Adventures in Wonderland");
    const results = await app.run(`await click('[aria-label="Find in the book"]');
      type(await until(() => $('.book-search input:not(:disabled)')), 'Cheshire'); await sleep(50);
      $('.book-search').requestSubmit(); await until(() => /\\d+ result/.test($('.search-count').textContent) && !$('[aria-label=Searching]'));
      return $$('.found mark').map((mark) => mark.textContent);`);
    assert.ok(results.length > 3 && results.every((text) => text.toLowerCase() === 'cheshire'), `${results}`);

    const word = await app.select();
    await app.run(`byText('.selection-menu button', 'Translate').click();
      type(await until(() => $('.lookup input')), 'сөз'); await until(() => $('.lookup a[href*="translate.google"]')); type($('.lookup input'), 'сөз'); await sleep(50);
      byText('.lookup button', 'Save word').click(); await until(() => byText('.lookup button', 'Saved'));`);
    const { words, decks } = await app.run(`return { words: await core('words'),
      decks: [await core('words_deck'), await core('quotes_deck', {})].map((deck) => String.fromCharCode(...new Uint8Array(deck).slice(0, 2))) };`);
    assert.deepEqual(words.map((one) => [one.word, one.translation]), [[word, 'сөз']]);
    assert.deepEqual(decks, ['PK', 'PK']); // zip
  });
});

test('a word is found in a dictionary without internet', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  await (await open(dir)).close();
  const db = new DatabaseSync(path.join(dir, 'dictionaries.db')); // the window of the system can't be clicked from a test
  db.exec(`INSERT INTO dictionaries VALUES (1, 'My words', 1)`);
  db.close();
  const id = 2 ** 32; // the first article of dictionary 1
  const app = await open(dir);
  await app.add(path.join(samples, BOOKS[0]));
  await app.read(await app.run(`return titles()[0]`));
  await app.run(`await view().goToFraction(0.3); await sleep(500);`);
  const word = await app.select();
  await app.close();
  const again = new DatabaseSync(path.join(dir, 'dictionaries.db'));
  again.prepare('INSERT INTO articles VALUES (?, ?)').run(id, 'first <img src=x>\nsecond');
  again.prepare('INSERT INTO words VALUES (?, ?, ?)').run(word.toLowerCase(), id, word);
  again.close();

  const next = await open(dir);
  await next.read(await next.run(`return titles()[0]`));
  await next.run(`await view().goToFraction(0.3); await sleep(500);`);
  assert.equal(await next.select(), word);
  await next.run(`byText('.selection-menu button', 'Translate').click(); await until(() => $('.lookup-articles article'));`);
  if (process.env.SHOTS) await next.screenshot(path.join(process.env.SHOTS, 'lookup.png'));
  const article = await next.run(`return [$('.lookup-articles b').textContent, $('.lookup-articles p').textContent, $('.lookup-articles small').textContent]`);
  assert.deepEqual(article, [word, 'first <img src=x>\nsecond', 'My words']);
  await next.toShelf();
  await next.run(`await click('a[href="/words"]'); (await until(() => $('.page-icons [aria-label="More"]'))).click(); (await until(() => byText('button', 'Offline dictionaries'))).click(); await until(() => $('.dictionaries li'));`);
  if (process.env.SHOTS) await next.screenshot(path.join(process.env.SHOTS, 'dictionaries.png'));
  await next.run(`await click('.dictionaries button'); await until(() => !$('.dictionaries'));`);
  assert.deepEqual(await next.run(`return core('look_up', { text: arguments[0], lang: 'en' })`, word), []);
});

test('a card from the selection goes to Anki, Alt and the left arrow go back', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  // instead of the program that opens files on this computer
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gio'), `#!/bin/sh\ncp "$2" "${dir}/opened.apkg"\n`, { mode: 0o755 });
  const app = await open(dir, { env: { PATH: `${bin}:${process.env.PATH}:${os.homedir()}/.cargo/bin` } });
  await app.add(path.join(samples, BOOKS[0]));
  await app.read("Alice's Adventures in Wonderland");
  // a turn that is still moving closes the menu, so the last page has to stop first
  await app.run(`for (let i = 0; i < 6; i++) { await click('[aria-label="Next page"]'); await sleep(150); } await sleep(500);`);
  const word = await app.select();
  const menu = await app.run(`await sleep(100); const { left, right } = $('.selection-menu').getBoundingClientRect(); return left >= 0 && right <= innerWidth;`);
  assert.ok(menu, 'the whole menu is on the screen');
  await app.run(`byText('.selection-menu button', 'Card').click();
    const field = await until(() => $('.dialog textarea'));
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Why?');
    field.dispatchEvent(new Event('input', { bubbles: true })); await sleep(50);
    byText('.dialog button', 'Open in Anki').click(); await until(() => !$('.dialog'));`);
  const [note] = await app.run(`return core('notes')`);
  assert.deepEqual([note.quote, note.text, note.question], [word, null, 'Why?']);
  const file = path.join(dir, 'opened.apkg');
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(fs.readFileSync(file).subarray(0, 2).toString(), 'PK');

  await app.run(`await click('[aria-label="Contents and notes"]'); const last = await until(() => $$('.toc button').at(-1)); await sleep(500);
    const range = $('.reader input[type=range]'); const from = Number(range.value);
    last.click(); await until(() => range.value - from > 0.5 && $('.reader-bar [title^="Back to the place"]'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true }));
    await until(() => Math.abs(range.value - from) < 0.001);`);
});

test('pages without empty margins are bigger, and nothing is cut', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(...BOOKS.slice(3, 5).map((name) => path.join(samples, name)));
  for (const { title, format } of await app.run(`return core('books')`)) {
    await app.read(title);
    // the words of a page, the page itself and the part of it on the screen
    const look = () => app.run(`const pages = () => view().renderer.getContents().filter(({ doc }) => doc?.querySelector('.textLayer span'));
      return (await until(() => pages().length && pages())).map(({ doc }) => {
        const frame = doc.defaultView.frameElement; const page = frame.getBoundingClientRect(); const seen = frame.parentElement.getBoundingClientRect();
        const scale = page.width / frame.offsetWidth;
        const cut = [...doc.querySelectorAll('.textLayer span')].filter((span) => span.textContent.trim() && span.getBoundingClientRect().width).filter((span) => {
          const { left, right, top, bottom } = span.getBoundingClientRect();
          const [x, y] = [page.left + (left + right) / 2 * scale, page.top + (top + bottom) / 2 * scale];
          return x < seen.left || x > seen.right || y < seen.top || y > seen.bottom;
        });
        return { width: page.width, seen: [seen.width, seen.height, seen.top], cut: cut.map((span) => span.textContent) };
      });`);
    await app.run(`for (let i = 0; i < 9; i++) { await view().next(); } await sleep(500);`);
    const [before] = await look();
    await app.run(`await click('[aria-label="Text and page settings"]'); (await until(() => $$('.switch').find((label) => label.textContent === 'Cut empty margins'))).click();
      const width = () => view().renderer.getContents().find(({ doc }) => doc?.querySelector('.textLayer span'))?.doc.defaultView.frameElement.getBoundingClientRect().width;
      await until(() => width() > arguments[0] * 1.02).catch(() => {}); await sleep(500);`, before.width);
    const [after] = await look();
    assert.ok(after.width > before.width * 1.02, `${format} is bigger: ${before.width} -> ${after.width}`);
    for (let i = 0; i < 5; i++) {
      const pages = await look();
      assert.deepEqual(pages.flatMap((page) => page.cut), [], `${format}: nothing is cut`);
      if (pages[1]) assert.deepEqual(pages[0].seen, pages[1].seen, `${format}: two pages of one size`);
      await app.run(`await view().next(); await sleep(400);`);
    }
    // the common setting is switched off again for the next book
    await app.run(`$$('.switch').find((label) => label.textContent === 'Cut empty margins').click(); await sleep(200);`);
    await app.toShelf();
  }
});

test('a pdf as text: one place, notes and search in both views', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[3]));
  await app.read((await app.run(`return core('books')`))[0].title);
  const shot = (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, `pdf-text-${name}.png`));
  const flip = (asText) => app.run(`if (!$('.popover')) await click('[aria-label="Text and page settings"]');
    const from = performance.now();
    (await until(() => $$('.switch').find((label) => label.textContent === 'Fit the text to the screen'))).click();
    await until(() => view()?.isFixedLayout === ${!asText} && view().lastLocation && $('.page-box') && $('.reader input[type=range]:not(:disabled)'), 20000);
    const ms = performance.now() - from; await sleep(1200); await click('[aria-label="Text and page settings"]'); return ms;`);
  const page = () => app.run(`await sleep(500); return Number($('.page-box input').value);`);
  const goTo = (number) => app.run(`const input = $('.page-box input'); input.focus(); await sleep(50); type(input, '${number}'); await sleep(50); input.form.requestSubmit(); await sleep(900);`);

  await goTo(40);
  t.diagnostic(`opened as text in ${Math.round(await flip(true))} ms`);
  assert.equal(await page(), 40);
  // the pictures of formulas have come, the text is in paragraphs
  await app.run(`const doc = view().renderer.getContents()[0].doc;
    await until(() => [...doc.querySelectorAll('img[data-cut]')].every((img) => img.src.startsWith('blob:') && img.naturalWidth), 20000);
    if (doc.querySelectorAll('p').length < 20) throw new Error('no paragraphs');`);
  // the page that is seen gets its pictures first, not the beginning of the part
  assert.equal(await app.run(`const { doc } = view().renderer.getContents()[0];
    const first = new Promise((resolve) => { new MutationObserver(([{ target }]) => resolve(target)).observe(doc, { subtree: true, attributeFilter: ['src'] }); });
    await view().book.fillPictures(doc);
    const img = await first; const all = [...doc.querySelectorAll('img[data-cut]')];
    const pageOf = (item) => item.dataset.cut.split(' ')[0];
    const far = (item) => { const box = item.getBoundingClientRect(); const frame = doc.defaultView.frameElement.getBoundingClientRect();
      return Math.abs(frame.left + box.left + box.width / 2 - innerWidth / 2) + Math.abs(frame.top + box.top + box.height / 2 - innerHeight / 2); };
    const nearest = all.reduce((best, item) => (far(item) < far(best) ? item : best));
    if (pageOf(nearest) === pageOf(all[0])) throw new Error('the test needs a page that is not the first');
    return pageOf(img) === pageOf(nearest);`), true);
  await shot('light');
  if (process.env.SHOTS) {
    for (const paper of ['Dark', 'Light']) {
      await app.run(`await click('[aria-label="Text and page settings"]'); await sleep(200);
        [...$$('.popover button, .popover label')].find((item) => item.textContent.trim().endsWith('${paper}')).click();
        await sleep(500); await click('[aria-label="Text and page settings"]'); await sleep(500);`);
      if (paper === 'Dark') await shot('dark');
    }
  }

  // a highlight in the text is seen on the page
  await goTo(12);
  assert.equal(await page(), 12);
  await app.run(`const { doc } = view().renderer.getContents()[0];
    let p = doc.querySelector('[data-page="22"]').closest('p, h1, h2, h3');
    const long = (node) => node.nodeType === 3 && node.length > 60;
    while (![...p.childNodes].some(long)) p = p.nextElementSibling;
    const range = doc.createRange(); const node = [...p.childNodes].find(long); range.setStart(node, 0); range.setEnd(node, 50);
    const selection = doc.getSelection(); selection.empty(); selection.addRange(range);
    doc.dispatchEvent(new Event('pointerup')); await click('.selection-menu .dots:not(.style-dots) button');
    await until(async () => (await core('notes')).length === 1);`);
  const [note] = await app.run(`return core('notes')`);
  assert.equal(note.chapter, 'Page 12');
  assert.match(note.position, /^epubcfi\(\/6\/46!\/4:\d+\)$/);
  const bookmarked = () => app.run(`return $('[aria-label="Bookmark this page"]').getAttribute('aria-pressed')`);
  await app.run(`await click('[aria-label="Bookmark this page"]'); await sleep(300);`);
  assert.equal(await bookmarked(), 'true');
  await shot('note');
  await flip(false);
  assert.equal(await page(), 12);
  assert.equal(await bookmarked(), 'true');
  const painted = await app.run(`const shown = () => view().renderer.getContents().flatMap(({ doc }) => ['yellow', 'green', 'blue', 'pink'].flatMap((color) => [...(doc?.defaultView.CSS.highlights.get('note-' + color) ?? [])].map(String)));
    return (await until(() => shown().length && shown()))[0];`);
  const only = (text) => text.replace(/[^a-z0-9]/gi, '');
  assert.equal(only(painted), only(note.quote));
  // every highlight costs time for every word of the page, so a page has only the ones it shows
  assert.deepEqual(await app.run(`return view().renderer.getContents().flatMap(({ doc }) => [...(doc?.defaultView.CSS.highlights ?? [])]).filter(([, ranges]) => !ranges.size).map(([name]) => name)`), []);

  // the search gives pages of the file, and the found words are on the screen
  await flip(true);
  await app.run(`await click('[aria-label="Find in the book"]'); const input = await until(() => $('.book-search input:not(:disabled)'));
    type(input, 'tangent'); await sleep(50); input.form.requestSubmit(); await until(() => $$('.found').length > 3, 30000);`);
  const found = await app.run(`const group = $$('.found')[2]; const old = view().lastLocation; group.querySelector('button').click();
    await until(() => view().lastLocation.section.current !== old.section.current, 20000); await sleep(500); return group.querySelector('h3').textContent;`);
  assert.equal(`Page ${await page()}`, found);
  assert.ok(await app.run(`return view().lastLocation.range.toString().replaceAll('\\u00AD', '').toLowerCase().includes('tangent')`));
  await shot('search');
});

const KAZAKH = 'Қазақстан Республикасының Ұлттық кітапханасы мемлекеттік бағдарламаларға сәйкес оқырмандарға қызмет көрсетеді, сондай-ақ ғылыми-зерттеу жұмыстарын жүргізеді. ';

test('long words are divided, places and copied text do not change', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  const file = path.join(tempDir(t), 'kazakh.fb2');
  // the tag says "en", as in many files
  fs.writeFileSync(file, `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Kazakh</book-title><lang>en</lang></title-info></description>
    <body><section><title><p>Кітапхана</p></title>${`<p>${KAZAKH.repeat(4)}<emphasis>курсив</emphasis> ${KAZAKH}</p>`.repeat(30)}</section></body></FictionBook>`);
  await app.add(file, path.join(samples, BOOKS[0]));

  for (const [title, language] of [['Kazakh', 'kk'], ["Alice's Adventures in Wonderland", 'en']]) {
    await app.read(title);
    await app.run(`for (let i = 0; i < 6; i++) { await click('[aria-label="Next page"]'); await sleep(150); }`);
    const page = await app.run(`
      const { doc, index } = view().renderer.getContents()[0];
      const plain = await view().book.sections[index].createDocument();
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      let hyphens = 0, divided = 0, checked = 0; const wrong = [];
      const clean = (text) => text.replaceAll('\\u00AD', '');
      for (let node; (node = walker.nextNode());) {
        for (const { index: at } of node.data.matchAll(/\\u00AD/g)) {
          hyphens++;
          const box = (from) => { const range = doc.createRange(); range.setStart(node, from); range.setEnd(node, from + 1); return range.getBoundingClientRect(); };
          if (at && box(at - 1).top !== box(at + 1).top) divided++;
        }
        // the same place in the page and in the book without hyphens has the same words
        const word = [...node.data.matchAll(/[\\p{L}\\u00AD]{6,}/gu)].at(-1);
        if (!word || checked > 60 || !node.parentElement.closest('p')) continue;
        checked++;
        const range = doc.createRange(); range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
        const place = view().resolveNavigation(view().getCFI(index, range));
        const [here, there] = [place.anchor(doc).toString(), place.anchor(plain).toString()];
        if (clean(here) !== clean(word[0]) || there !== clean(word[0])) wrong.push([word[0], here, there]);
      }
      return { hyphens, divided, checked, wrong };`);
    t.diagnostic(`${title}: ${JSON.stringify(page)}`);
    assert.ok(page.hyphens > 20 && page.divided > 0 && page.checked > 5, JSON.stringify(page));
    assert.deepEqual(page.wrong, []);

    const word = await app.select();
    const [note] = await app.run(`await click('[aria-label="Highlight: green"]');
      return until(async () => { const notes = await core('notes'); return notes.length > arguments[0] && notes.filter((note) => note.quote === arguments[1]); });`, language === 'kk' ? 0 : 1, word);
    assert.ok(note && !JSON.stringify(note).includes('\u00AD'), 'the note has no hyphens inside');

    const copied = await app.run(`const { doc } = view().renderer.getContents()[0]; doc.getSelection().selectAllChildren(doc.body);
      const clipboardData = new DataTransfer(); doc.body.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
      return clipboardData.getData('text/plain');`);
    assert.ok(copied.length > 500 && !copied.includes('\u00AD'));
    await app.toShelf();
  }
});

test('a bookmark and a color are on the screen before they are saved', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[0]));
  await app.read("Alice's Adventures in Wonderland");
  await app.run(`await view().goToFraction(0.3); await sleep(300);`);
  // the disk is slow, or it is full
  await app.run(`const { fetch } = window;
    window.disk = { wait: 1500, full: false };
    window.fetch = async (url, options) => {
      if (!/(add|delete)_note/.test(String(url))) return fetch(url, options);
      await sleep(window.disk.wait);
      if (window.disk.full) return new Response(JSON.stringify({ status: 500, message: 'no space' }), { headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'error' } });
      return fetch(url, options);
    };`);
  const button = `$('[aria-label="Bookmark this page"]')`;
  const marked = `${button}.getAttribute('aria-pressed') === 'true'`;

  const time = await app.run(`await until(() => !${button}.disabled); const start = performance.now(); ${button}.click(); await until(() => ${marked}); return performance.now() - start;`);
  assert.ok(time < 300, `the bookmark waited ${time} ms`);
  assert.equal((await app.run(`return core('notes', { bookId: null })`)).length, 0);
  // taken away before it was saved. it can be returned while the message is there, then it is gone
  await app.run(`${button}.click(); await until(() => !(${marked})); await until(() => /removed/.test($('.toast.show')?.textContent)); await until(() => !$('.toast.show'), 12000); await sleep(2000);`);
  assert.equal((await app.run(`return core('notes', { bookId: null })`)).length, 0);

  assert.ok(await app.select());
  await app.run(`$('.selection-menu .dots:not(.style-dots) button').click(); await until(() => view().renderer.getContents().some(({ overlayer }) => overlayer?.element.querySelector('rect, path')), 1000);`);
  await app.run(`window.disk.wait = 0; await until(async () => (await core('notes', { bookId: null })).length === 1);`);

  // a bookmark that could not be saved goes away with a message
  await app.run(`window.disk.full = true; ${button}.click(); await until(() => document.body.innerText.includes('no space')); await until(() => !(${marked}));`);
  assert.equal((await app.run(`window.disk.full = false; return core('notes', { bookId: null })`)).length, 1);
});

test('a page turned just before closing is not lost', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  let app = await open(dir);
  await app.add(path.join(samples, BOOKS[0]));
  await app.read("Alice's Adventures in Wonderland");
  await app.run(`await sleep(1500);`); // the first page is saved
  const place = await app.run(`const range = $('.reader input[type=range]'); const old = range.value;
    await click('[aria-label="Next page"]'); await until(() => range.value !== old);
    setTimeout(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', ctrlKey: true, bubbles: true, cancelable: true })));
    return Number(range.value);`);
  const start = Date.now();
  while (await app.run('return true').catch(() => false)) assert.ok(Date.now() - start < 3000, 'the window is still open');
  // the page is saved 800 ms after a turn, so a window that is gone earlier did it on closing
  assert.ok(Date.now() - start < 700, `closed in ${Date.now() - start} ms`);
  await app.close();
  app = await open(dir);
  const [book] = await app.run(`return core('books')`);
  assert.ok(Math.abs(book.progress - place) < 0.001, `${book.progress} and ${place}`);
});

const NOTES = `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><book-title>Notes</book-title><lang>en</lang></title-info></description>
  <body><section><title><p>One</p></title><p id="first">Some words<a l:href="#n1" type="note">[1]</a> and more<sup><a l:href="#n2">2</a></sup>, then <a l:href="#n1">other words</a>.</p>
  <p>A picture has a note too<a l:href="#n3" type="note">3</a>.</p>${'<p>More text of the chapter.</p>'.repeat(200)}</section></body>
  <body name="notes"><title><p>Notes</p></title>
    <section id="n1"><title><p>1</p></title><p>The first note.</p><p>Its second part.</p></section>
    <section id="n2"><p><a l:href="#first">2</a> The note of <strong>another</strong> kind.</p></section>
    <section id="n3"><p>See <image l:href="#none"/></p></section></body></FictionBook>`;

test('a footnote opens next to its number', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'notes.fb2');
  fs.writeFileSync(file, NOTES);
  const app = await open(dir);
  await app.add(file);
  await app.read('Notes');
  const press = (text) => app.run(`const link = [...view().renderer.getContents()[0].doc.querySelectorAll('a')].find((a) => a.textContent === arguments[0]);
    link.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); link.click();`, text);
  const note = () => app.run(`return (await until(() => $('.lookup-note'))).textContent`);
  const place = () => app.run(`return view().lastLocation.section.current`);

  await press('[1]');
  assert.equal(await note(), 'The first note.\nIts second part.');
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'footnote.png'));
  await app.run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await until(() => !$('.lookup'));`);
  await press('2');
  assert.equal(await note(), 'The note of another kind.');
  const before = await place();
  await app.run(`byText('.lookup button', 'Go to the note').click(); await until(() => !$('.lookup') && view().lastLocation.section.current !== arguments[0]);
    await click('[aria-label="Return"]'); await until(() => view().lastLocation.section.current === arguments[0]);`, before);

  // a picture and an ordinary link: the reader goes there
  for (const text of ['3', 'other words']) {
    await press(text);
    await app.run(`await until(() => view().lastLocation.section.current !== arguments[0]); if ($('.lookup')) throw new Error('a window over the note');
      await click('[aria-label="Return"]'); await until(() => view().lastLocation.section.current === arguments[0]);`, before);
  }
});

const WORDS = 'The quick brown fox jumps over the lazy dog and runs away into the dark forest. ';
const PAGE = `<html lang="en"><head><title>A page</title><style>body { display: none }</style><script>top.hacked = 'script'</script></head>
  <body onload="top.hacked = 'onload'"><header><nav><a href="#two">to the second</a> <a href="other.html">other file</a></nav></header>
  <main><h1>First</h1><p style="position: fixed" onclick="top.hacked = 'click'">${WORDS.repeat(100)}</p>
  <img src="x" onerror="top.hacked = 'onerror'" alt="lost picture"><iframe srcdoc="<script>top.hacked = 'iframe'</script>"></iframe>
  <svg><script>top.hacked = 'svg'</script></svg><a href="javascript:top.hacked = 'link'">bad link</a>
  <h2 id="two">Second</h2><p>${WORDS.repeat(100)}</p></main></body></html>`;

test('plain text, markdown and a page of html', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  const files = {
    'my story.txt': new TextEncoder().encode(`CHAPTER I\n\n${WORDS.repeat(60).replace(/(.{50,68}) /g, '$1\n')}\n\nCHAPTER II\n\nThe cheshire cat.\n\n${WORDS.repeat(60)}`),
    'guide.md': new TextEncoder().encode(`---\nauthor: Me\n---\n# My guide\n\n- one\n- **two**\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<script>top.hacked = 'md'</script>\n\n${WORDS.repeat(100)}\n\n## End\n\n\`code\` and the cheshire cat, ${WORDS.repeat(100)}`),
    'page.htm': new TextEncoder().encode(PAGE),
  };
  const paths = Object.entries(files).map(([name, bytes]) => {
    fs.writeFileSync(path.join(dir, name), bytes);
    return path.join(dir, name);
  });
  const app = await open(dir);
  await app.add(...paths);
  const books = await app.run(`return core('books')`);
  assert.deepEqual(books.map((book) => [book.title, book.author, book.format]).sort(), [['A page', null, 'html'], ['My guide', 'Me', 'md'], ['My story', null, 'txt']]);

  const look = () => app.run(`await sleep(400); const { doc } = view().renderer.getContents()[0];
    return { html: doc.body.innerHTML.replaceAll('\\u00ad', ''), toc: view().book.toc.map(({ label, subitems }) => [label, ...(subitems ?? []).map((one) => one.label)]), parts: view().book.sections.length };`);
  const shot = (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, `${name}.png`));

  await app.read('My story');
  const story = await look();
  assert.deepEqual(story.toc, [['CHAPTER I'], ['CHAPTER II']]);
  assert.equal(story.html.match(/<p/g).length, 1, 'the cut lines are one paragraph');
  await shot('txt');
  const [mark] = await app.run(`await click('[aria-label="Find in the book"]'); type(await until(() => $('.book-search input:not(:disabled)')), 'cheshire'); await sleep(50);
    $('.book-search').requestSubmit(); await until(() => $('.found mark')); return $$('.found mark').map((one) => one.textContent);`);
  assert.equal(mark, 'cheshire');
  await app.toShelf();

  await app.read('My guide');
  const guide = await look();
  assert.deepEqual(guide.toc, [['My guide', 'End']]);
  assert.match(guide.html, /<li><strong>two<\/strong><\/li>[\s\S]*<td>1<\/td>/);
  await shot('md');
  // the place in the book stays
  const place = await app.run(`await view().goTo('#end'); await sleep(1200); return view().lastLocation.cfi;`);
  await app.toShelf();
  await app.read('My guide');
  assert.equal(await app.run(`await sleep(400); return view().lastLocation.cfi;`), place);
  await app.toShelf();

  await app.read('A page');
  const page = await look();
  assert.deepEqual([page.toc, page.parts], [[['First', 'Second']], 2]);
  assert.match(page.html, /lost picture/);
  assert.doesNotMatch(page.html, /<(script|iframe|svg|img|style)|\son\w+=|javascript:|style=|other\.html/);
  await shot('html');
  await app.run(`const { doc } = view().renderer.getContents()[0]; [...doc.querySelectorAll('a')].find((a) => a.textContent.startsWith('to the')).click();
    await until(() => view().lastLocation.section.current === 1);`);
  assert.equal(await app.run(`return window.hacked ?? '';`), '');
});

// a small pdf of three pages. the font is only named, as in many old files: every program takes its own
function pdfWithoutFont() {
  const page = (content) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F 6 0 R >> >> /Contents ${content} 0 R >>`;
  const stream = (text) => `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>', page(7), page(8), page(8),
    '<< /Type /Font /Subtype /TrueType /BaseFont /Arial /Encoding /WinAnsiEncoding >>',
    stream('BT /F 24 Tf 40 300 Td (Hello) Tj ET'), stream('1 0 0 rg 0 0 150 400 re f')];
  let pdf = '%PDF-1.4\n';
  const places = objects.map((object, i) => {
    const place = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return place;
  });
  const table = pdf.length;
  return `${pdf}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((place) => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`;
}

test('pages of a pdf are drawn by pdfium, and by pdf.js where it can not', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'fonts.pdf');
  fs.writeFileSync(file, pdfWithoutFont(), 'latin1');
  const app = await open(dir);
  await app.add(path.join(samples, 'calculus-made-easy.pdf'), file);
  const DRAW = `const draw = (index, size) => view().book.drawPage(index, size); const started = (index) => until(() => draw(index, { width: 60, height: 80 }), 15000);`;

  await app.run(`bookLink((title) => title.includes('Calculus')).click(); await until(() => $('.reader input[type=range]:not(:disabled)'));`);
  const compared = await app.run(`${DRAW} await started(50);
    // ink in squares of 10x10, because the edges of letters are always a bit different
    const ink = ({ data, width, height }) => {
      const squares = new Float64Array(Math.ceil(width / 10) * Math.ceil(height / 10));
      for (let i = 0; i < data.length; i += 4) squares[Math.floor(i / 4 / width / 10) * Math.ceil(width / 10) + Math.floor((i / 4) % width / 10)] += 255 - data[i];
      return squares;
    };
    const difference = (one, two) => one.reduce((sum, value, i) => sum + Math.abs(value - two[i]), 0) / one.reduce((sum, value) => sum + value, 0);
    const results = [];
    for (const index of [12, 60, 130]) {
      const old = view().book.drawPage;
      view().book.drawPage = undefined;
      const canvas = await view().book.getPicture(index, 500);
      view().book.drawPage = old;
      const right = ink(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height));
      const size = { width: canvas.width, height: canvas.height };
      const picture = await draw(index, size);
      results.push({ index, same: difference(right, ink(picture)), other: difference(right, ink(await draw(index + 1, size))),
        clear: picture.data.some((value, i) => i % 4 === 3 && value !== 255) });
    }
    return results;`);
  t.diagnostic(JSON.stringify(compared));
  for (const { index, same, other, clear } of compared) {
    assert.equal(clear, false, 'a page is never transparent');
    assert.ok(same < 0.25 && other > 0.5, `page ${index}: ${same} from pdf.js, ${other} from the next page`);
  }
  await app.run(`await view().goTo(60); await sleep(700);`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'pdfium.png'));
  await app.toShelf();

  await app.run(`bookLink((title) => title.toLowerCase().includes('fonts')).click(); await until(() => $('.reader input[type=range]:not(:disabled)'));`);
  const answers = await app.run(`${DRAW} const red = await started(1); await view().goTo(0);
    const ink = await until(() => { const canvas = view().renderer.getContents().map(({ doc }) => doc?.querySelector('canvas')).find((one) => one?.width); if (!canvas) return;
      return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, i) => i % 4 === 0 && value < 100) && 'letters'; });
    return { red: [...red.data.slice(0, 4)], first: await draw(0, { width: 300, height: 400 }), ink };`);
  assert.deepEqual(answers, { red: [255, 0, 0, 255], first: null, ink: 'letters' });
});

test('own font and own colors stay after a restart', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  const fonts = path.join(import.meta.dirname, '../../client/public/foliate-js/vendor/pdfjs/standard_fonts');
  const font = (name) => ({ name, data: fs.readFileSync(path.join(fonts, name)).toString('base64') });
  const PAGE = `const shown = () => { const { doc } = view().renderer.getContents()[0]; const text = doc.querySelector('p') ?? doc.body;
    const css = (element) => doc.defaultView.getComputedStyle(element);
    return { font: css(text).fontFamily, faces: [...doc.fonts].filter((face) => face.status === 'loaded').map((face) => face.weight).sort(), paper: css(doc.documentElement).backgroundColor, ink: css(text).color }; };
    const settings = async () => { if (!$('.popover')) await click('[aria-label="Text and page settings"]'); await until(() => $('.popover')); };
    const add = (files) => { const list = new DataTransfer(); for (const { name, data } of files) list.items.add(new File([bytes(data)], name));
      const input = $('.own-fonts input'); input.files = list.files; input.dispatchEvent(new Event('change', { bubbles: true })); };`;
  const paint = `const paint = (i, color) => type($$('.popover input[type=color]')[i], color);`;

  let app = await open(dir);
  await app.add(path.join(samples, 'alice-in-wonderland.epub'), path.join(samples, 'calculus-made-easy.pdf'));
  const titles = Object.fromEntries((await app.run(`return core('books')`)).map(({ format, title }) => [format, title]));
  await app.read(titles.epub);
  const bad = await app.run(`${PAGE} await view().goTo(3); await settings(); add([{ name: 'bad.ttf', data: btoa('not a font at all') }]);
    await until(() => $('.own-fonts .error')); return { ...shown(), list: $$('.own-font').length };`);
  assert.deepEqual([bad.faces, bad.list], [[], 0]);

  const mine = await app.run(`${PAGE} add(arguments[0]); await until(() => $('.own-font [aria-pressed=true]') && shown().faces.length); return { ...shown(), list: $$('.own-font').map((one) => one.textContent), error: Boolean($('.own-fonts .error')), hint: $('.own-fonts .muted')?.textContent };`,
    [font('LiberationSans-Regular.ttf'), font('LiberationSans-Bold.ttf')]);
  assert.match(mine.font, /^MaqrosOwn/);
  assert.deepEqual([mine.list, mine.error], [['Liberation Sans'], false]);
  assert.match(mine.hint, /no letters ә ғ қ/); // Russian is in this font, Kazakh is not

  const colors = await app.run(`${PAGE} ${paint} byText('.papers button', 'Aa My colors').click(); await until(() => $('.popover input[type=color]')); paint(0, '#102030'); await sleep(50); paint(1, '#e0d0c0'); await sleep(500);
    return { ...shown(), mode: $('.reader').dataset.mode };`);
  assert.deepEqual([colors.paper, colors.ink, colors.mode], ['rgb(16, 32, 48)', 'rgb(224, 208, 192)', 'dark']);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'own.png'));
  await app.close();

  app = await open(dir);
  await app.read(titles.epub);
  const again = await app.run(`${PAGE} await until(() => shown().faces.length); return shown();`);
  assert.deepEqual([again.font, again.paper], [mine.font, 'rgb(16, 32, 48)']);
  const removed = await app.run(`${PAGE} await settings(); await click('.own-font .btn-icon'); await until(() => !$('.own-font')); await sleep(300); return shown();`);
  assert.doesNotMatch(removed.font, /MaqrosOwn/);
  await app.toShelf();
  await app.read(titles.pdf);
  assert.equal(await app.run(`await sleep(500); return $('.reader').classList.contains('paper-dark')`), true);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'own-pdf.png'));
});

test('the next page is ready before it is turned, and the old one stays until then', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, 'alice-in-wonderland.epub'), path.join(samples, 'alice-illustrations.cbz'), path.join(samples, 'calculus-made-easy.pdf'));
  // what is seen in every frame while something is done: pages with text or a picture in the window
  const WATCH = `const docs = new Set(); view().addEventListener('load', ({ detail }) => docs.add(detail.doc));
    const box = view().getBoundingClientRect();
    const seen = () => [...new Set([...docs, ...view().renderer.getContents().map(({ doc }) => doc)])].filter((doc) => {
      const frame = doc?.defaultView?.frameElement; const rect = frame?.getBoundingClientRect();
      const full = doc?.querySelector('#canvas') ? doc.querySelector('canvas') : doc?.body?.innerText?.trim() || doc?.querySelector('img, svg');
      return frame && full && rect.width && getComputedStyle(frame).visibility === 'visible' && rect.right > box.left + 2 && rect.left < box.right - 2;
    }).length;
    const watch = async (act) => { const all = []; let on = true; const step = () => { all.push(seen()); if (on) requestAnimationFrame(step); }; requestAnimationFrame(step); await act(); await sleep(100); on = false; return [Math.min(...all), Math.max(...all)]; };`;
  for (const word of ['Adventures in', 'llustrations', 'Calculus']) {
    await app.run(`const link = await until(() => bookLink((title) => title.includes(arguments[0]))); link.click(); await until(() => $('.reader input[type=range]:not(:disabled)'), 20000);`, word);
    const result = await app.run(`${WATCH}
      if (view().isFixedLayout) await view().goTo(3); else await view().goToFraction(view().getSectionFractions()[4] - 0.0002);
      await sleep(1500);
      const { renderer } = view(); const place = () => view().lastLocation.cfi; const old = place();
      const index = () => view().lastLocation.section.current; const from = index();
      const ahead = docs.size;
      const turn = await watch(() => view().next()); const to = place(); await sleep(700);
      // two keys at once, the second does not wait for the first
      const quick = await watch(() => Promise.all([view().prev(), sleep(40).then(() => view().prev())]));
      const drag = renderer.drag && await (async () => { await sleep(1000); await renderer.drag(-200); const both = seen(); await renderer.drag(0, true); await sleep(50); return [both, seen()]; })();
      return { ahead, turn, quick, moved: to !== old, sections: [from, index()], drag };`);
    t.diagnostic(`${word}: ${JSON.stringify(result)}`);
    assert.ok(result.ahead > 1 && result.moved, word);
    assert.ok(result.turn[0] > 0 && result.quick[0] > 0, `${word}: never an empty window`);
    if (result.drag) assert.ok(result.drag[0] > result.drag[1], `${word}: the next page comes with the finger`);
    await app.toShelf();
  }
});

test('an arabic book goes from right to left, a chinese one is found in both writings', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  const app = await open(dir);
  const file = (name, text) => { fs.writeFileSync(path.join(dir, name), `${text}\n\n`.repeat(200)); return path.join(dir, name); };
  await app.add(file('arabic.txt', 'ذهبت إلى المكتبة لقراءة كتاب عن علم الفلك.'), file('chinese.txt', '我們明天去圖書館看天文學的書。'));
  await app.read('Arabic');
  const PLACE = `const range = $('.reader input[type=range]'); const turned = async (action) => { const old = Number(range.value); action(); await until(() => Number(range.value) !== old); return Math.sign(range.value - old); };
    const key = (name) => document.dispatchEvent(new KeyboardEvent('keydown', { key: name, code: name, bubbles: true }));`;
  const book = await app.run(`${PLACE} const { doc } = view().renderer.getContents()[0];
    return { lang: doc.documentElement.lang, dir: doc.documentElement.dir, slider: getComputedStyle(range).direction,
      left: await turned(() => key('ArrowLeft')), right: await turned(() => key('ArrowRight')), next: await turned(() => $('[aria-label="Next page"]').click()), last: $('.reader > footer').lastElementChild.ariaLabel };`);
  assert.deepEqual(book, { lang: 'ar', dir: 'rtl', slider: 'rtl', left: 1, right: -1, next: 1, last: 'Previous page' });
  assert.equal(typeof await app.select(), 'string');
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'arabic.png'));
  await app.toShelf();
  const found = await app.run(`return until(async () => { const books = await core('find_in_books', { text: '图书馆', bookId: null, limit: 3 }); return books.length && books[0].hits[0].excerpt.find((piece) => piece.found).text; }, 20000);`);
  assert.equal(found, '圖書館');
});

test('a book of 200 MB', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  // a real pdf, then 200 MB that no page uses, then its end again
  const pdf = fs.readFileSync(path.join(samples, 'calculus-made-easy.pdf'));
  const end = pdf.subarray(pdf.lastIndexOf('startxref')).toString('latin1');
  const added = await app.run(`const filler = new Uint8Array(1024 * 1024).fill(32); const start = performance.now();
    choose([new File([bytes(arguments[0]), '\\n', ...Array(200).fill(filler), '\\n', arguments[1]], 'big.pdf')]);
    await until(() => $$('.book').length === 1 || $('.failed'), 50000); return Math.round(performance.now() - start);`, pdf.toString('base64'), end);
  const [book] = await app.run(`return core('books')`);
  assert.ok(book.sizeBytes > 200 * 1024 * 1024);
  const opened = await app.run(`const start = performance.now(); await click('.book-link'); await until(() => $('.reader input[type=range]:not(:disabled)'));
    const time = Math.round(performance.now() - start);
    const old = $('.reader input[type=range]').value; await click('[aria-label="Next page"]'); await until(() => $('.reader input[type=range]').value !== old); return time;`);
  t.diagnostic(`added in ${added} ms, opened in ${opened} ms`);
  assert.ok(opened < 5000, `opened in ${opened} ms`);
});
