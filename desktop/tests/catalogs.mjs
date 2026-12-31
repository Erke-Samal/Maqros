// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/catalogs.mjs, a catalog on this computer. another port is another site for the app
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const ATOM = 'application/atom+xml;profile=opds-catalog';
const feed = (title, body) => [ATOM, `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>${title}</title>${body}</feed>`];
const book = (title, url, more = '') => `<entry><title>${title}</title><author><name>Wells, Herbert</name></author><summary>&lt;p&gt;About ${title}&lt;/p&gt;</summary>
  <link rel="http://opds-spec.org/image/thumbnail" type="image/png" href="/cover.png"/>
  <link rel="http://opds-spec.org/acquisition" type="application/fb2+xml" href="${url}"/>${more}</entry>`;

async function serve(t, pages) {
  const asked = []; // [address, the password that came]
  const server = http.createServer((request, answer) => {
    asked.push([request.url, request.headers.authorization ?? '']);
    const page = pages(request.url, request);
    if (!page) answer.writeHead(404).end();
    else if (page.to) answer.writeHead(302, { Location: page.to }).end();
    else if (page.status) answer.writeHead(page.status).end();
    else answer.writeHead(200, { 'Content-Type': page[0] }).end(page[1]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { asked, home: `http://127.0.0.1:${server.address().port}`, host: `127.0.0.1:${server.address().port}` };
}

test('books from a catalog', { timeout: 90000 }, async (t) => {
  const time = fs.readFileSync(path.join(samples, 'time-machine.fb2'));
  const other = await serve(t, (url) => (url === '/time.fb2' ? ['application/fb2+xml', time] : null));
  const secret = `Basic ${Buffer.from('me:sécret').toString('base64')}`;
  const { asked, home } = await serve(t, (url, { headers }) => {
    if (headers.authorization !== secret) return { status: 401 };
    if (url === '/opds') return feed('Test library', `<link rel="search" type="${ATOM}" href="/find?q={searchTerms}"/>
      <entry><title>New books</title><content>All of them</content><link rel="subsection" type="${ATOM}" href="new/"/></entry>`);
    if (url === '/new/') return feed('New books', `<link rel="next" type="${ATOM}" href="?page=2"/>${book('The Time Machine', '/get/1')}${book('Broken', '/broken')}`);
    if (url === '/new/?page=2') return feed('New books', book('Last one', '/get/1'));
    if (url === `/find?q=${encodeURIComponent('уақыт & b')}`) return feed('Found', book('Уақыт', '/get/1'));
    if (url === '/get/1') return { to: `${other.home}/time.fb2` };
    if (url === '/broken') return ['application/fb2+xml', 'nothing'];
    if (url === '/cover.png') return ['image/png', PNG];
    return null;
  });

  const app = await open(tempDir(t));
  await app.run(`await click('a[href$="/catalogs"]'); (await until(() => byText('.page-tools button', 'Add a catalog'))).click(); await until(() => $('dialog'));`);
  const add = (url, user = '', password = '') => app.run(`type($('[name=url]'), arguments[0]); type($('[name=user]'), arguments[1]); type($('[name=password]'), arguments[2]);
    $('dialog [type=submit]').click(); await sleep(50); await until(() => !$('dialog') || $('dialog .error')); return $('dialog .error')?.textContent;`, url, user, password);
  assert.equal(await add('file:///etc/passwd'), 'this is not an address');
  assert.equal(await add(`${home}/opds`), 'this catalog needs a name and a password');
  assert.equal(await add(`${home}/opds`, 'me', 'sécret'), null);

  const heading = (text) => app.run(`await until(() => $('h1')?.textContent === arguments[0])`, text);
  await heading('Test library');
  await app.run(`byText('.catalog-open strong', 'New books').click()`);
  await heading('New books');
  const covers = await app.run(`return until(() => $$('.catalog-book img').length === 2 && $$('.catalog-book img').every((img) => img.naturalWidth === 1))`);
  assert.ok(covers);
  assert.deepEqual(await app.run(`return [...$('.catalog-book .catalog-info').children].slice(0, 3).map((el) => el.textContent)`), ['The Time Machine', 'Herbert Wells', 'About The Time Machine']);
  await app.run(`byText('button', 'Show more').click(); await until(() => $$('.catalog-book').length === 3 && !byText('button', 'Show more'));`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'catalog.png'));

  // the file is on another site: nothing goes there before a yes, and the password never does
  const press = (name) => app.run(`(await until(() => byText('dialog button', arguments[0]))).click(); await until(() => !$('dialog') && !$('.catalog-files .spinner'));`, name);
  await app.run(`$('.catalog-files button').click(); await until(() => $('dialog')?.textContent.includes(arguments[0]));`, other.host);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'catalog-ask.png'));
  await press('Cancel');
  assert.deepEqual(other.asked, []);
  await app.run(`$('.catalog-files button').click()`);
  await press('Go to the site');
  assert.deepEqual(other.asked, [['/time.fb2', '']]);
  await app.run(`await until(() => byText('.catalog-files a', 'Open'))`);
  const books = await app.run(`return core('books')`);
  assert.deepEqual(books.map(({ title, author, format }) => [title, author, format]), [['The Time Machine', 'Herbert Wells', 'fb2']]);

  // a file that is not a book does not come into the library
  await app.run(`$$('.catalog-files button')[0].click(); await until(() => $('.toast').textContent.includes('broken'));`);
  assert.equal((await app.run(`return core('books')`)).length, 1);

  // after the book the same page is here, and the search takes any letters
  await app.run(`byText('.catalog-files a', 'Open').click(); await until(() => location.pathname.startsWith('/read/')); await sleep(300); history.back();`);
  await heading('New books');
  await app.run(`byText('.page-tools button', 'Back').click()`);
  await heading('Test library');
  await app.run(`type($('input[type=search]'), 'уақыт & b'); $('form[role=search]').requestSubmit();`);
  await heading('Found');

  assert.ok(asked.length > 6);
  // the page can not send the app to an address of its own
  const list = await app.run(`return core('catalogs')`);
  assert.deepEqual(Object.keys(list[0]).sort(), ['id', 'title', 'url', 'user']);
  assert.equal(await app.run(`return core('open_catalog', { id: arguments[0], link: 99999, hosts: [] }).catch((error) => error.status)`, list[0].id), 404);
});
