// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/backup.mjs, the whole library in one file and back
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

const FONT = path.resolve(import.meta.dirname, '../../client/public/foliate-js/vendor/pdfjs/standard_fonts/LiberationSans-Regular.ttf');
const book = (number) => path.join(samples, BOOKS[number]);
const shot = (app, name) => process.env.SHOTS && app.run('await sleep(500)').then(() => app.screenshot(path.join(process.env.SHOTS, `${name}.png`)));

const SETTINGS = `await click('a[href^="/settings"]'); await tab('Books and notes'); await until(() => $('.backups'));`;
// what a page keeps by itself. a box is made the same way as in utils/store.js
const BOXES = `const box = (name, mode, work) => new Promise((resolve, reject) => {
    const opening = indexedDB.open(name, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('files', { keyPath: 'key' });
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const transaction = opening.result.transaction('files', mode);
      const request = work(transaction.objectStore('files'));
      transaction.oncomplete = () => { opening.result.close(); resolve(request.result); };
      transaction.onabort = () => reject(transaction.error);
    };
  });
  const kept = async () => ({ mark: localStorage.getItem('mark'), fonts: (await box('maqros-fonts', 'readonly', (store) => store.getAll())).map((font) => font.family),
    picture: (await box('maqros-picture', 'readonly', (store) => store.getAll())).map(({ file }) => file.type) });`;
// the page starts again after a restore, so the wait goes in short runs
async function restored(app) {
  for (let i = 0; i < 100; i++) {
    const text = await app.run(`return !window.old && $('.backups [role=status]')?.textContent`).catch(() => '');
    if (text) return text;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(await app.run('return document.body.innerText'));
}

test('a library goes to another device in one file, and the old one can come back', { timeout: 120000 }, async (t) => {
  const file = path.join(tempDir(t), 'maqros.zip');
  let app = await open(tempDir(t), { env: { MAQROS_SAVE_FILE: file } });
  await app.add(book(0), book(1));
  await app.run(`${BOXES} const [first] = await core('books'); await core('save_progress', { id: first.id, position: 'here', progress: 0.4 });
    localStorage.setItem('mark', 'one');
    const data = bytes(arguments[0]).buffer;
    await box('maqros-fonts', 'readwrite', (store) => store.put({ key: 'any', family: 'any', weight: 400, italic: false, data }));
    const canvas = Object.assign(document.createElement('canvas'), { width: 20, height: 20 }); canvas.getContext('2d').fillRect(0, 0, 9, 9);
    const file = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg'));
    await box('maqros-picture', 'readwrite', (store) => store.put({ key: 'back', file }));`, fs.readFileSync(FONT).toString('base64'));
  await app.run(SETTINGS);
  const saved = await app.run(`byText('.backups button', 'Save a backup').click(); return (await until(() => $('.backups [role=status] p'))).textContent;`);
  assert.equal(saved, 'The backup is saved.');
  assert.ok(fs.statSync(file).size > fs.statSync(book(0)).size + fs.statSync(book(1)).size);
  await app.close();

  app = await open(tempDir(t), { env: { MAQROS_PICK_FILE: file } });
  await app.add(book(2));
  await app.run(`localStorage.setItem('mark', 'two'); ${SETTINGS}`);
  await app.run(`window.old = true; byText('.backups button', 'Restore from a file').click(); await until(() => byText('dialog button', 'Choose a file')); await sleep(400);`);
  await shot(app, 'restore');
  await app.run(`byText('dialog button', 'Choose a file').click();`);
  assert.equal(await restored(app), 'The library is restored.');
  await shot(app, 'restored');
  assert.deepEqual(await app.run(`${BOXES} return kept()`), { mark: 'one', fonts: ['Liberation Sans'], picture: ['image/jpeg'] });
  assert.deepEqual(await app.run(`return (await core('books')).map((book) => book.progress).sort()`), [0, 0.4]);
  await app.run(`await click('a.logo'); await until(() => titles().length === 2);`);
  await app.read((await app.run('return titles()'))[0]); // the file of the book is really there
  await app.toShelf();

  // and back
  await app.run(`${SETTINGS} window.old = true; (await until(() => byText('.backups button', 'Return to it'))).click(); (await until(() => byText('dialog button', 'Return'))).click();`);
  assert.equal(await restored(app), 'The library is restored.');
  assert.deepEqual(await app.run(`${BOXES} return kept()`), { mark: 'two', fonts: [], picture: [] });
  assert.equal(await app.run(`return (await core('books')).length`), 1);
  await app.close();
});

test('own copies, and a file that is not a backup', { timeout: 90000 }, async (t) => {
  const wrong = path.join(tempDir(t), 'wrong.zip');
  fs.writeFileSync(wrong, 'not a zip');
  const app = await open(tempDir(t), { env: { MAQROS_PICK_FILE: wrong } });
  await app.add(book(0));
  await app.run(`await core('keep_own_copy', new TextEncoder().encode('{"settings":{"mark":"kept"}}'), undefined);
    await core('keep_own_copy', new TextEncoder().encode('{}'));`); // the second is not due
  await app.run(`localStorage.setItem('mark', 'now'); ${SETTINGS} window.old = true; await until(() => $('.own-copies'));`);
  await shot(app, 'own-copies');
  assert.equal(await app.run(`return $$('.own-copies li').length`), 1);

  const error = await app.run(`byText('.backups button', 'Restore from a file').click(); (await until(() => byText('dialog button', 'Choose a file'))).click();
    return (await until(() => $('.backups .error'))).textContent;`);
  assert.equal(error, 'this file is not a backup of Maqros');
  assert.deepEqual(await app.run(`return [localStorage.getItem('mark'), (await core('books')).length]`), ['now', 1]);

  // the books of an own copy are taken from the library of now
  await app.run(`await until(() => !$('dialog')); await click('.own-copies button'); (await until(() => byText('dialog button', 'Restore'))).click();`);
  assert.equal(await restored(app), 'The library is restored.');
  assert.equal(await app.run(`return localStorage.getItem('mark')`), 'kept');
  await app.run(`await click('a.logo'); await until(() => titles().length === 1);`);
  await app.read((await app.run('return titles()'))[0]);
  await app.close();
});

test('a damaged library is noticed at the start, and its last copy comes back', { timeout: 120000 }, async (t) => {
  const dir = tempDir(t);
  let app = await open(dir);
  await app.add(book(0));
  await app.run(`await core('add_note', { note: { kind: 'thought', text: 'mine' } }); localStorage.setItem('mark', 'one');
    await core('keep_own_copy', new TextEncoder().encode('{"settings":{"mark":"one"},"fonts":[],"picture":null}'));`);
  await app.close();
  const database = path.join(dir, 'maqros.db');
  for (const end of ['-wal', '-shm']) fs.rmSync(database + end, { force: true });
  fs.writeFileSync(database, 'not a database');

  app = await open(dir);
  const text = await app.run(`return (await until(() => $('dialog'))).textContent;`);
  assert.match(text, /could not be read.*last copy/);
  await shot(app, 'damaged');
  assert.equal(await app.run(`return document.activeElement.className`), 'btn btn-primary');
  await app.run(`window.old = true; $('dialog .btn-primary').click();`);
  assert.equal(await restored(app), 'The library is restored.');
  assert.equal(await app.run(`return !!$('dialog') || (await core('notes')).length + (await core('books')).length`), 2);
  await app.run(`await click('a.logo'); await until(() => titles().length === 1);`);
  await app.read((await app.run('return titles()'))[0]);
});
