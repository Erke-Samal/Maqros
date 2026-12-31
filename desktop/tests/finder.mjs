// SPDX-License-Identifier: AGPL-3.0-or-later
// covers and descriptions, with a site on this computer in place of openlibrary.org
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function serve(t, pages) {
  const asked = [];
  const server = http.createServer((request, answer) => {
    const url = new URL(request.url, 'http://x');
    asked.push(url.pathname);
    const page = pages(url);
    if (!page) answer.writeHead(404).end();
    else if (page.to) answer.writeHead(302, { Location: page.to }).end();
    else answer.end(Buffer.isBuffer(page) ? page : JSON.stringify(page));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { asked, env: { MAQROS_TEST_BOOKS: `http://127.0.0.1:${server.address().port}` } };
}

const shot = async (app, name) => {
  if (!process.env.SHOTS) return;
  await app.run('await sleep(300)');
  await app.screenshot(path.join(process.env.SHOTS, name));
};
const work = (n, title, author, cover) => ({ key: `/works/OL${n}W`, title, author_name: [author], first_publish_year: 1895, cover_i: cover, subject: ['Time travel', 'a_mark'] });
const books = (app) => app.run(`return (await core('books')).map(({ title, author }) => ({ title, author }))`);

test('a found cover and description are saved only with the book', { timeout: 60000 }, async (t) => {
  const { asked, env } = await serve(t, ({ pathname }) => {
    if (pathname === '/search.json') return { docs: [work(1, 'The Time Machine!', 'Herbert George Wells', 5), work(2, 'Other', 'Nobody', 6)] };
    if (pathname === '/works/OL1W/editions.json') return { entries: [{ covers: [5] }, { covers: [7] }, { covers: [-1] }] };
    if (pathname === '/b/id/7-L.jpg') return PNG;
    if (pathname === '/works/OL1W.json') return { description: { value: 'A traveller.\n----------\nlinks' } };
    if (pathname === '/b/id/5-L.jpg') return { to: '/far' };
    if (pathname === '/b/id/6-L.jpg') return { to: 'http://127.0.0.1:1/' }; // another site
    return pathname === '/far' ? PNG : null;
  });
  const app = await open(tempDir(t), { env });
  await app.add(path.join(samples, 'time-machine.fb2'));
  const before = await books(app);
  assert.deepEqual(asked, []);

  await app.run(`await inMenu('', 'Edit');
    (await until(() => byText('.find-book button', 'Find the cover and the description'))).click();
    await until(() => $$('.found-books button').length === 2 && $('.found-books img')?.naturalWidth === 1);`);
  await shot(app, 'found.png');
  await app.run(`$('.found-books button').click(); await until(() => $('.new-cover img')); const first = $('.new-cover img').src;
    (await until(() => $('.find-book .cover-pages button:has(img)'))).click(); await until(() => $('.new-cover img') && $('.new-cover img').src !== first);`);
  await shot(app, 'found-form.png');
  assert.deepEqual(await books(app), before); // nothing is saved yet
  await app.run(`const old = $('.book img')?.src; byText('dialog button', 'Save').click();
    await until(() => !$('dialog') && $('.book img') && $('.book img').src !== old && $('.book img').naturalWidth);`);
  const [saved] = await books(app);
  assert.deepEqual([saved.title, saved.author], ['The Time Machine!', 'Herbert George Wells']);
  assert.equal(asked.filter((url) => url === '/b/id/5-L.jpg').length, 1);
});

test('many books: only the same book, and only empty places', { timeout: 60000 }, async (t) => {
  const { asked, env } = await serve(t, ({ pathname, searchParams }) => {
    if (pathname !== '/search.json') return pathname.startsWith('/works/') ? { description: 'Found words' } : PNG;
    const title = searchParams.get('title');
    return { docs: title.includes('Time') ? [work(1, title, searchParams.get('author'), 5)] : [work(3, `${title} 2`, 'Nobody', 5)] };
  });
  const app = await open(tempDir(t), { env });
  await app.add(...BOOKS.slice(0, 2).map((name) => path.join(samples, name)));
  const names = async () => (await books(app)).map(({ title, author }) => `${title} ${author}`).sort();
  const before = await names();
  await app.run(`await click('.page-icons [aria-label=Select]'); await until(() => $('.picked-bar'));
    byText('.picked-bar button', 'Select all').click(); await sleep(50);
    byText('.picked-bar button', 'Find covers').click(); await until(() => $('dialog'));`);
  await shot(app, 'find-many.png');
  assert.deepEqual(asked, []);
  await app.run(`byText('dialog button', 'Find').click(); await until(() => $('dialog').textContent.includes('Books found: 1'), 20000);
    byText('dialog button', 'Close').click();`);
  assert.deepEqual(await names(), before);
});

test('no connection is said in words', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t), { env: { MAQROS_TEST_BOOKS: 'http://127.0.0.1:1' } });
  await app.add(path.join(samples, 'time-machine.fb2'));
  const error = await app.run(`await inMenu('', 'Edit');
    (await until(() => byText('.find-book button', 'Find the cover and the description'))).click();
    return (await until(() => $('.find-book .error'))).textContent;`);
  assert.equal(error, 'no connection to the site');
});
