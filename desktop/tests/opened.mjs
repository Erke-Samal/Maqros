// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/opened.mjs
// "Open with" in a file manager: the program gets the paths of books
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { BOOKS, open, samples, tempDir } from './page.mjs';

const [epub, fb2, , pdf] = BOOKS.map((name) => path.join(samples, name));
const reading = `await until(() => location.pathname.startsWith('/read/') && $('.reader input[type=range]:not(:disabled)'), 30000);`;

test('a book from a file manager starts the program and is opened', { timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  const copy = path.join(dir, 'Моя книга 100%.epub');
  fs.copyFileSync(epub, copy);
  let app = await open(dir, copy);
  const first = await app.run(`${reading} return location.pathname;`);
  const books = await app.run(`return core('books')`);
  assert.equal(books.length, 1);
  assert.equal(first, `/read/${books[0].id}`);
  assert.ok(books[0].hasCover);
  assert.ok(fs.existsSync(copy)); // only a copy goes to the library

  await app.close();
  fs.rmSync(copy);
  app = await open(dir, pathToFileURL(epub).href); // the same book from another place, and as an address
  assert.equal(await app.run(`${reading} return location.pathname;`), first);
  assert.equal((await app.run(`return core('books')`)).length, 1);
});

test('the open program takes books too', { timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  const app = await open(dir);
  assert.equal(await app.startAgain(pdf), 0);
  const first = await app.run(`${reading} return location.pathname;`);

  // several books: the library shows them, also when it is open already
  await app.toShelf();
  assert.equal(await app.startAgain(epub, fb2, pdf), 0);
  await app.run(`await until(() => location.pathname === '/library' && $$('.book').length === 3, 30000);`);
  assert.match(await app.run(`return until(() => $('.toast.show')?.innerText);`), /2 books added/);

  // a book that is here already is opened, and the second start of the same one changes nothing
  assert.equal(await app.startAgain(pdf), 0);
  await app.run(`await until(() => location.pathname === arguments[0]);`, first);
  assert.equal((await app.run(`return core('books')`)).length, 3);

  // a deleted book comes back
  await app.toShelf();
  await app.run(`await core('delete_book', { id: arguments[0] });`, first.split('/').at(-1));
  assert.equal(await app.startAgain(pdf), 0);
  await app.run(`await until(() => location.pathname === arguments[0]); ${reading}`, first);

  // not a book, a broken book
  await app.toShelf();
  const [picture, broken] = [path.join(dir, 'photo.png'), path.join(dir, 'broken.epub')];
  fs.writeFileSync(picture, 'png');
  fs.writeFileSync(broken, 'not a zip');
  assert.equal(await app.startAgain(picture), 0);
  await app.run(`await until(() => $('.toast').innerText.includes('photo.png: this format is not supported'));`);
  assert.equal(await app.startAgain(broken), 0);
  await app.run(`await until(() => /broken.epub: .*(broken|damaged)/.test($('.toast').innerText));`);
  assert.equal(await app.run(`return location.pathname`), '/library');
  assert.equal((await app.run(`return core('books')`)).length, 3);
  // the page never learns where the files are, and can't ask for others
  assert.match(await app.run(`return core('read_opened', { number: 99, from: 0, to: 9 }).then(() => '', (err) => JSON.stringify(err));`), /not opened/);
});
