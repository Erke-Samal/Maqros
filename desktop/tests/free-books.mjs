// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/free-books.mjs, the free libraries are played by a site on this computer
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

test('a free book is found on the internet and comes into the library', { timeout: 90000 }, async (t) => {
  const alice = fs.readFileSync(path.join(samples, 'alice-in-wonderland.epub'));
  const asked = [];
  const pages = (titles, meant) => JSON.stringify({ query: { searchinfo: meant && { suggestion: meant }, pages: titles.map((title, i) => ({ title, index: i })) } });
  const server = http.createServer((request, answer) => {
    const url = new URL(request.url, 'http://here');
    const words = url.searchParams.get('query') ?? url.searchParams.get('gsrsearch') ?? url.searchParams.get('srsearch') ?? '';
    asked.push([url.pathname, words, request.headers['user-agent'], request.headers.cookie]);
    const send = (type, body) => answer.writeHead(200, { 'Content-Type': type }).end(body);
    if (url.pathname === '/ebooks/search.opds/') {
      const entry = (number, title) => `<entry><title>${title}</title><content type="text">Lewis Carroll</content><link type="application/atom+xml;profile=opds-catalog" rel="subsection" href="/ebooks/${number}.opds"/></entry>`;
      return send('application/atom+xml', `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Books</title>${words === 'alice wonderland' ? entry(11, 'Alice in Wonderland') + entry(13, 'Alice with a program') + entry(14, 'Alice is a page') : ''}</feed>`);
    }
    if (url.pathname === '/w/api.php') {
      if (words.includes('intitle:')) return send('application/json', pages(words === 'intitle:нос' ? ['Нос (Гоголь)/1', 'ЭСБЕ/Нос'] : []));
      return send('application/json', pages([], { 'alise wonderland': 'alice wonderland' }[words]));
    }
    if (url.pathname === '/ebooks/11.epub3.images') return answer.writeHead(302, { Location: '/cache/11.epub' }).end();
    if (url.pathname === '/cache/11.epub') return send('application/epub+zip', alice);
    if (url.pathname === '/ebooks/13.epub3.images') return send('application/epub+zip', 'MZ this is a program');
    if (url.pathname === '/ebooks/14.epub3.images') return send('text/html', '<html>Please wait</html>');
    if (url.searchParams.get('format') === 'epub-3') return send('application/epub+zip', alice);
    return answer.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });

  const app = await open(tempDir(t), { env: { MAQROS_TEST_LIBRARIES: `http://127.0.0.1:${server.address().port}/` } });
  const find = (text) => app.run(`type(await until(() => $('.find-free input')), arguments[0]); $('.find-free button').click(); await sleep(150); await until(() => !$('.find-free .spinner')); return $$('.catalog-book .catalog-info').map((one) => [...one.children].slice(0, 3).map((el) => el.textContent));`, text);
  await app.run(`await click('a[href$="/catalogs"]'); await until(() => $('.find-free input'));`);
  assert.deepEqual(asked, []); // nothing goes out before the button
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'free-start.png'));

  // a slip in a word: one library knows what was meant, the other is asked again
  assert.deepEqual((await find('alise wonderland'))[0], ['Alice in Wonderland', 'Lewis Carroll', 'Project Gutenberg']);
  assert.ok(await app.run(`return document.body.innerText.includes('Found by the words: alice wonderland')`));
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'free-found.png'));

  const take = (title) => app.run(`$$('.catalog-book').find((one) => one.querySelector('strong').textContent === arguments[0]).querySelector('.catalog-files button').click();
    await until(() => !$('.catalog-files .spinner') && $('.toast')); return $('.toast').textContent;`, title);
  assert.match(await take('Alice with a program'), /there is a program inside/);
  assert.equal((await app.run(`return core('books')`)).length, 0);
  await take('Alice in Wonderland');
  await app.run(`await until(() => byText('.catalog-files a', 'Open'))`);
  assert.deepEqual((await app.run(`return core('books')`)).map(({ title, format }) => [title, format]), [['Alice in Wonderland', 'epub']]);

  // cyrillic, on the wrong keyboard
  // the test site plays both Wikisources, so there are two answers
  assert.deepEqual((await find('yjc'))[0], ['Нос', 'Гоголь', 'Викитека']);
  assert.deepEqual([...new Set(asked.map(([, , agent, cookie]) => `${agent} ${cookie}`))], ['Maqros undefined']);

  // from the search of the library
  await app.run(`await click('a[href$="/library"]'); type(await until(() => $('.page-tools input[type=search], header input[type=search]')), 'нос'); (await until(() => $('.empty a[href$="/catalogs"]'))).click(); await until(() => $('.find-free input')?.value === 'нос' && $$('.catalog-book').length);`);
});
