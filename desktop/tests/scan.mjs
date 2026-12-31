// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a book of pictures gets its words: a page in Russian, one in Kazakh and one in English
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const SCAN = path.join(import.meta.dirname, 'files/scan.pdf');
const shot = async (app, name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, `${name}.png`));
const SEARCH = `
  const find = async (word) => {
    const input = await until(() => $('.book-search input:not(:disabled)'));
    type(input, word);
    await sleep(50);
    $('.book-search').requestSubmit();
    await sleep(50);
    await until(() => !$('.reader-panel [role=progressbar]') && /\\d/.test($('.search-count').textContent), 20000);
    return $$('.found mark').map((mark) => mark.textContent);
  };`;

test('a scan can be searched, marked and read as text', async (t) => {
  const app = await open(tempDir(t));
  await app.add(SCAN);
  const [title] = await app.run('return titles();');
  await app.read(title);
  await app.run(`await click('[aria-label="Find in the book"]');
    await until(() => byText('.recognizer button', 'Recognize the text'));`);
  await shot(app, 'scan-ask');
  const time = await app.run(`const from = performance.now();
    byText('.recognizer button', 'Recognize the text').click();
    await until(() => $('.recognizer [role=status]'));
    await until(() => !$('.recognizer'), 90000);
    return performance.now() - from;`);
  t.diagnostic(`3 pages: ${Math.round(time)} ms`);

  const found = await app.run(`${SEARCH}
    return [await find('дневнике'), await find('жылдамдықты'), await find('remembers more')];`);
  assert.deepEqual(found, [['дневнике'], ['жылдамдықты'], ['remembers more']]);
  const pages = await app.run(`const id = location.pathname.split('/').at(-1);
    return core('recognized_pages', { id });`);
  assert.deepEqual(pages.map(({ page, lang }) => [page, lang]), [[0, 'rus'], [1, 'kaz'], [2, 'eng']]);

  // the letters lie over the picture
  const place = await app.run(`await click('.found button');
    const span = await until(() => view().renderer.getContents()
      .flatMap(({ doc }) => [...doc?.querySelectorAll('.words span') ?? []]).find((word) => /remembers/.test(word.textContent) && word.getBoundingClientRect().width)); // it gets a size later
    const range = span.ownerDocument.createRange();
    range.setStart(span.firstChild, 0);
    range.setEnd(span.firstChild, 'remembers'.length);
    const page = span.closest('.textLayer').getBoundingClientRect();
    const box = range.getBoundingClientRect();
    return { x: (box.left - page.left) / page.width, y: (box.top - page.top) / page.height, width: box.width / page.width };`);
  const word = pages[2].lines.flat().find((item) => item[4] === 'remembers');
  const [x, y, width] = word.map((side) => side / 10000);
  assert.ok(Math.abs(place.x - x) < 0.01 && Math.abs(place.y - y) < 0.01, JSON.stringify([place, word]));
  assert.ok(Math.abs(place.width / width - 1) < 0.1, JSON.stringify([place, word]));
  await shot(app, 'scan-found');
  assert.ok((await app.select())?.length >= 7);

  // the same words in the search of all books, and as flowing text
  await app.toShelf();
  await app.run(`await until(async () => JSON.stringify(await core('find_in_books', { text: 'жылдамдықты', bookId: null, limit: 5 })).includes('ылдамдықты'), 20000);`);
  await app.read(title);
  await app.run(`await click('[aria-label="Text and page settings"]');
    (await until(() => $$('.switch').find((label) => /Fit the text/.test(label.textContent)))).querySelector('input').click();
    await until(() => view()?.renderer?.getContents().some(({ doc }) => /Человек, который читает медленно/.test(doc?.body?.textContent.replaceAll('\\u00AD', ''))), 20000);`);
  await shot(app, 'scan-text');
});

test('the work can be stopped and goes on later, a djvu with words does not need it', async (t) => {
  const app = await open(tempDir(t));
  await app.add(SCAN, path.join(samples, 'foundations-of-geometry.djvu'));
  const names = await app.run('return titles();');
  const title = names.find((name) => /scan/i.test(name));
  await app.read(title);
  const left = await app.run(`await click('[aria-label="Text and page settings"]');
    (await until(() => byText('.recognizer button', 'Recognize the text'))).click();
    await until(() => /[12] of 3/.test($('.recognizer')?.textContent), 60000);
    byText('.recognizer button', 'Stop').click();
    return (await until(() => $$('.recognizer button').find((button) => /Recognize the/.test(button.textContent)))).textContent;`);
  assert.match(left, /last page|other 2/);
  await app.toShelf();
  await app.read(title);
  await app.run(`await click('[aria-label="Text and page settings"]');
    (await until(() => $$('.recognizer button').find((button) => /last page|other 2/.test(button.textContent)))).click();
    await until(() => !$('.recognizer'), 60000);`);

  await app.toShelf();
  await app.read(names.find((name) => name !== title));
  await app.run(`await click('[aria-label="Text and page settings"]'); await sleep(1500);
    if ($('.recognizer')) throw new Error('this djvu has its own words');`);
});
