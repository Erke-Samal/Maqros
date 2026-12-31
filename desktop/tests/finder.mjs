// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// covers and descriptions, with a site on this computer in place of the five real ones
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { BOOKS, open, samples, tempDir } from './page.mjs';

// a picture of two colors looks like a cover, of one like a blank sheet
function png(width, height, top, bottom) {
  const part = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const rows = Array.from({ length: height }, (_, y) => Buffer.from([0, ...Array.from({ length: width }, () => (y < height / 2 ? top : bottom)).flat()]));
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(rows))), part('IEND', Buffer.alloc(0))]);
}
const COVER = png(200, 300, [180, 40, 40], [240, 230, 200]);
const OTHER = png(200, 310, [30, 60, 160], [240, 230, 200]);
const BLANK = png(200, 300, [255, 255, 255], [255, 255, 255]);

async function serve(t, pages) {
  const asked = [];
  const server = http.createServer((request, answer) => {
    const url = new URL(request.url, 'http://x');
    asked.push(url.pathname);
    const page = pages(url, request.method);
    if (!page) answer.writeHead(404).end();
    else if (page.to) answer.writeHead(302, { Location: page.to }).end();
    else answer.end(Buffer.isBuffer(page) || typeof page === 'string' ? page : JSON.stringify(page));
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
const entry = (id, title, author, about) => `<entry><title>${title}</title><link rel="http://schemas.google.com/books/2008/thumbnail" href="x"/>
  <dc:creator>${author}</dc:creator><dc:date>2004</dc:date><dc:language>en</dc:language><dc:identifier>${id}</dc:identifier><dc:description>${about}</dc:description></entry>`;
const feed = (...entries) => `<feed xmlns:dc="http://purl.org/dc/terms">${entries.join('')}</feed>`;
const none = { '/search': { results: [] }, '/search-works': [], '/': { data: { Page: { media: [] } } }, '/search.json': { docs: [] }, '/books/feeds/volumes': feed() };
const books = (app) => app.run(`return (await core('books')).map(({ title, author }) => ({ title, author }))`);

test('the answers of all sites are one list, and a cover is saved only with the book', { timeout: 60000 }, async (t) => {
  const { asked, env } = await serve(t, ({ pathname, searchParams }) => {
    if (pathname === '/books/feeds/volumes') return feed(entry('g1', 'The Time Machine', 'H. G. Wells', 'Cut...'), entry('g2', 'The Time Machine, notes', 'Nobody Wells', ''));
    if (pathname === '/books/feeds/volumes/g1') return entry('g1', 'The Time Machine', 'H. G. Wells', 'A traveller goes to the year 802701 and tells about it.').replace('<entry>', '<entry xmlns:dc="d">');
    if (pathname === '/books/content') return searchParams.get('id') === 'g1' ? COVER : BLANK;
    if (pathname === '/search') {
      return { results: [{ trackId: 7, trackName: 'The Time Machine', artistName: 'H. G. Wells', releaseDate: '2011-01-01', genres: ['Classics', 'Books'], description: '<b>Short</b>', artworkUrl100: 'https://a.mzstatic.com/art/100x100bb.jpg' }] };
    }
    if (pathname.startsWith('/art/')) return BLANK; // the best site has a blank sheet, the next one is taken
    if (pathname === '/search.json') return { docs: [work(1, 'The Time Machine', 'Herbert George Wells', 5), work(2, 'Time Machine Wells', 'Wells', 6)] };
    if (pathname === '/works/OL1W.json') return { description: { value: 'A traveller.\n----------\nlinks' } };
    if (pathname.startsWith('/b/id/5-')) return { to: '/far' };
    if (pathname.startsWith('/b/id/6-')) return { to: 'http://127.0.0.1:1/' }; // another site
    return pathname === '/far' ? OTHER : none[pathname];
  });
  const app = await open(tempDir(t), { env });
  await app.add(path.join(samples, 'time-machine.fb2'));
  const before = await books(app);
  assert.deepEqual(asked, []);

  const rows = await app.run(`await inMenu('', 'Edit');
    (await until(() => byText('.find-book button', 'Find the cover and the description'))).click();
    await until(() => $('.found-books img')?.naturalWidth === 200 && !byText('.find-book small', 'Still searching'));
    return $$('.found-books button').map((row) => row.textContent);`);
  assert.equal(rows[0], 'The Time MachineH. G. Wells, 1895Google Books · Apple Books · Open Library');
  assert.equal(rows.filter((row) => row.startsWith('The Time MachineH.')).length, 1);
  await shot(app, 'found.png');
  const form = await app.run(`$('.found-books button').click(); await until(() => $('.new-cover img')); const first = $('.new-cover img').src;
    await until(() => $$('.cover-pages img').length === 2 && $('.cover-pages [aria-pressed=true]') && $('[name=about]').value);
    const chosen = $$('.cover-pages button').findIndex((one) => one.ariaPressed === 'true');
    $$('.cover-pages button')[1].click(); await until(() => $('.new-cover img') && $('.new-cover img').src !== first);
    return { chosen, about: $('[name=about]').value, year: $('[name=year]').value };`);
  await shot(app, 'found-form.png');
  assert.equal(form.chosen, 0);
  assert.ok(form.about.length > 20 && form.year, JSON.stringify(form));
  assert.deepEqual(await books(app), before); // nothing is saved yet
  await app.run(`const old = $('.book img')?.src; byText('dialog button', 'Save').click();
    await until(() => !$('dialog') && $('.book img') && $('.book img').src !== old && $('.book img').naturalHeight === 310);`);
  const [saved] = await books(app);
  assert.deepEqual([saved.title, saved.author], ['The Time Machine', 'H. G. Wells']);
  assert.equal(asked.filter((url) => url === '/b/id/5-L.jpg').length, 1);
});

test('many books: only the same book, and only empty places', { timeout: 60000 }, async (t) => {
  const { asked, env } = await serve(t, ({ pathname, searchParams }) => {
    if (pathname === '/books/feeds/volumes') {
      return searchParams.get('q').includes('Time') ? feed(entry('g1', 'The Time Machine', 'Wells', 'Cut...')) : feed(entry('g3', "Alice's Adventures in Wonderland 2", 'Nobody', ''));
    }
    if (pathname === '/books/feeds/volumes/g1') return '<entry xmlns:dc="d"><title>A</title><dc:identifier>g1</dc:identifier><dc:description>Found words</dc:description></entry>';
    return pathname === '/books/content' ? COVER : none[pathname]; // Apple answers nothing at all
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
