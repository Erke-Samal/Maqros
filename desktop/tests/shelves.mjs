// SPDX-License-Identifier: AGPL-3.0-or-later
// the empty library, the search by fields, saved searches, and one change for several books
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

const shot = async (app, name) => {
  if (!process.env.SHOTS) return;
  await app.run('await sleep(300)'); // the picture is a frame behind
  await app.screenshot(path.join(process.env.SHOTS, name));
};

test('the empty library sets the language and the theme', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await shot(app, 'welcome.png');
  await app.run(`byText('.welcome button', 'Dark').click(); await until(() => document.documentElement.dataset.mode === 'dark');
    byText('.welcome button', 'Қазақша').click(); await until(() => document.documentElement.lang === 'kk');`);
  assert.notEqual(await app.run(`return $('.welcome h2').textContent`), 'Your library is empty');
  await shot(app, 'welcome-dark.png');
  await app.run(`byText('.welcome button', 'English').click(); await click('.welcome a[href="/catalogs"]'); await until(() => location.pathname === '/catalogs');`);
});

test('fields in the search, a saved search, and one change for several books', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(...BOOKS.slice(0, 4).map((name) => path.join(samples, name)));
  const search = (text) => app.run(`type($('.search input'), arguments[0]); await sleep(150); return titles();`, text);
  assert.equal((await search('format:pdf')).length, 1);
  assert.equal((await search('-format:pdf')).length, 3);
  assert.equal((await search('is:unread')).length, 4);
  await search('');

  // the author, the numbers of a series and a genre for two books at once
  await app.run(`byText('.filters button', 'Select').click(); await until(() => $('.picked-bar'));
    $$('.book-link')[0].click(); $$('.book-link')[1].click(); await sleep(50); byText('.picked-bar button', 'Edit').click(); await until(() => $('.dialog [name=author]'));
    type($('.dialog [name=author]'), 'Somebody'); type($('.dialog [name=series]'), 'Classics'); type($('.dialog [name=genres]'), 'Fantasy, Old');
    (await until(() => $('.dialog .switch input'))).click(); await sleep(50);`);
  await shot(app, 'edit-many.png');
  await app.run(`byText('.dialog button', 'Save').click(); await until(() => !$('.dialog') && !$('.picked-bar'));`);
  const books = await app.run(`return (await core('books')).filter((book) => book.series === 'Classics').map((book) => [book.author, book.seriesNumber, book.genres.includes('Fantasy') && book.genres.includes('Old')])`);
  assert.deepEqual(books.sort((a, b) => a[1] - b[1]), [['Somebody', 1, true], ['Somebody', 2, true]]);

  assert.equal((await search('genre:old author:somebody')).length, 2);
  await shot(app, 'search-fields.png');
  await app.run(`byText('button', 'Save this search').click(); type(await until(() => $('[name=search-name]')), 'Old ones'); await sleep(50);
    byText('.dialog button', 'Save').click(); await until(() => $('.filters select').value === 'search:Old ones');`);
  assert.equal(await app.run(`return $('.search input').value + titles().length`), '2');
  await app.run(`$('[aria-label="Forget this search"]').click(); await until(() => titles().length === 4);`);
  assert.equal(await app.run(`return $$('.filters optgroup').some((group) => group.label === 'Saved searches')`), false);
});
