// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/link.mjs
// maqros://read/<id>?at=<place>, the link "Open in the book" in the notes for Obsidian
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

test('a link opens the book at its place', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  let app = await open(dir);
  const now = () => app.run(`await until(() => $('.reader input[type=range]:not(:disabled)') && view()?.lastLocation); await sleep(300);
    return { path: location.pathname, cfi: view().lastLocation.cfi };`);
  await app.add(path.join(samples, BOOKS[0]), path.join(samples, BOOKS[1]));
  const [first, second] = await app.run(`return core('books')`);

  // a place in the middle of the first book, then the first page of the second one
  await app.read(first.title);
  const cfi = await app.run(`await view().goToFraction(0.5); await sleep(1200); return view().lastLocation.cfi;`);
  await app.toShelf();
  await app.read(second.title);
  const link = `maqros://read/${first.id}?at=${encodeURIComponent(cfi)}`;

  assert.equal(await app.startAgain(link), 0); // the second program ends, the first one shows the book
  await app.run(`await until(() => location.pathname.endsWith(arguments[0]));`, first.id);
  assert.deepEqual(await now(), { path: `/read/${first.id}`, cfi });

  // the same link once more, after some pages
  await app.run(`await view().goToFraction(0.1); await sleep(200);`);
  assert.equal(await app.startAgain(link), 0);
  await app.run(`await until(() => view()?.lastLocation?.cfi === arguments[0]);`, cfi);

  // a wrong place opens the last page, not the first one
  await app.run(`await sleep(1000);`);
  assert.equal(await app.startAgain(`maqros://read/${first.id}?at=epubcfi(/6/9999!/4)`), 0);
  await app.run(`await until(() => location.search.includes('9999'));`);
  assert.equal((await now()).cfi, cfi);

  assert.equal(await app.startAgain('maqros://read/00000000-0000-0000-0000-000000000000'), 0);
  const text = await app.run(`await until(() => location.pathname.includes('0000-') && $('.reader [role=alert]')); return $('.reader').innerText;`);
  assert.match(text, /not found/i);

  assert.equal(await app.startAgain('maqros://delete/everything'), 0);
  await app.run(`await until(() => $('.toast').innerText.includes('does not open a book'));`);
  assert.equal(await app.startAgain(), 0); // without a link it is only the same window
  assert.match(await app.run('return location.pathname'), /0000-/);

  await app.close();
  app = await open(dir, link); // the program was closed
  assert.deepEqual(await now(), { path: `/read/${first.id}`, cfi });
});
