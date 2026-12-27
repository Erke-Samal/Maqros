// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test desktop/tests/reader.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
      const saved = await app.run(`return until(async () => { const book = await core('book', { id: arguments[0] }); return book.progress > 0 && book; });`, book.id);
      assert.ok(Math.abs(saved.progress - places.at(-1)) < 0.001, `the place is saved: ${saved.progress} and ${places.at(-1)}`);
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
