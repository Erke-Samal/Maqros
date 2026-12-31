// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test desktop/tests/covers.mjs, small covers of the time before are taken from the books again
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

test('a small cover becomes bigger, a cover of the reader stays', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, 'sherlock-holmes.mobi'), path.join(samples, 'calculus-made-easy.pdf'), path.join(samples, 'alice-in-wonderland.epub'), path.join(samples, 'alice-illustrations.cbz'));
  const TOOLS = `
    const book = async (word) => (await core('books')).find((one) => one.title.includes(word));
    const cover = async (id) => createImageBitmap(new Blob([await core('book_cover', { id })]));
    const looked = () => JSON.parse(localStorage.getItem('covers-seen') ?? '[]').length;
  `;
  assert.equal(await app.run(`${TOOLS} return (await cover((await book('Sherlock')).id)).width`), 540, 'a new cover is big');
  await app.run(`${TOOLS}
    await until(() => looked() === 4, 50000);
    const put = async (id, picture, paint) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [360, Math.round(360 * picture.height / picture.width)];
      const ctx = canvas.getContext('2d');
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      if (paint) { ctx.fillStyle = paint; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      await window.__TAURI_INTERNALS__.invoke('set_cover', new Uint8Array(await jpeg.arrayBuffer()), { headers: { 'x-id': id, 'x-parcel': '0' } });
    };
    for (const [word, paint] of [['Sherlock'], ['Calculus'], ['Adventures in', '#205030'], ['llustrations']]) { const { id } = await book(word); await put(id, await cover(id), paint); }
    localStorage.removeItem('covers-seen');
    setTimeout(() => location.reload());`);
  const widths = await app.run(`${TOOLS}
    await until(() => $('.library') && looked() === 4, 30000);
    const widths = [];
    for (const word of ['Sherlock', 'Calculus', 'Adventures in', 'llustrations']) widths.push((await cover((await book(word)).id)).width);
    return widths;`);
  assert.equal(widths[0], 540);
  assert.ok(widths[1] > 360, `the first page of the pdf: ${widths[1]}`);
  assert.equal(widths[2], 360, 'the chosen cover');
  assert.ok(widths[3] > 360, `thin black lines on white: ${widths[3]}`);
});

test('a cover from the pages, and one drawn from the title', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, 'calculus-made-easy.pdf'));
  const shot = async (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, name));
  const seen = await app.run(`await inMenu('', 'Edit'); (await until(() => byText('.cover-choice button', 'A cover from the book'))).click();
    await until(() => $$('.cover-pages img').length === 12, 30000); $$('.cover-pages button')[2].click(); const page = (await until(() => $('.new-cover img'))).src; await sleep(200); return page;`);
  await shot('cover-pages.png');
  await app.run(`byText('.cover-choice button', 'Draw from the title').click(); await until(() => $('.new-cover img').src !== ${JSON.stringify(seen)}); await sleep(300);`);
  await shot('cover-drawn.png');
  const old = await app.run(`return $('.book img').src`);
  await app.run(`byText('dialog button', 'Save').click(); await until(() => !$('dialog') && $('.book img').src !== ${JSON.stringify(old)});`);
});
