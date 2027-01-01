// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/covers.mjs, small covers of the time before are taken from the books again
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { crc32, zip } from '../../client/src/writing/zip.js';
import { open, samples, tempDir } from './page.mjs';

test('a small cover becomes bigger, a cover of the reader stays', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, 'sherlock-holmes.mobi'), path.join(samples, 'calculus-made-easy.pdf'), path.join(samples, 'alice-in-wonderland.epub'), path.join(samples, 'alice-illustrations.cbz'));
  const TOOLS = `
    const book = async (word) => (await core('books')).find((one) => one.title.includes(word));
    const cover = async (id) => createImageBitmap(new Blob([await core('book_cover', { id })]));
    const looked = () => JSON.parse(localStorage.getItem('covers-seen-900') ?? '[]').length;
  `;
  assert.equal(await app.run(`${TOOLS} return (await cover((await book('Sherlock')).id)).width`), 668, 'as wide as the picture in the file');
  await app.run(`${TOOLS}
    await until(() => looked() === 4, 50000);
    const put = async (id, picture, paint, width) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [width, Math.round(width * picture.height / picture.width)];
      const ctx = canvas.getContext('2d');
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      if (paint) { ctx.fillStyle = paint; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      await window.__TAURI_INTERNALS__.invoke('set_cover', new Uint8Array(await jpeg.arrayBuffer()), { headers: { 'x-id': id, 'x-parcel': '0' } });
    };
    for (const [word, paint, width = 540] of [['Sherlock'], ['Calculus'], ['Adventures in', '#205030'], ['llustrations', null, 360]]) { const { id } = await book(word); await put(id, await cover(id), paint, width); }
    localStorage.removeItem('covers-seen-900');
    setTimeout(() => location.reload());`);
  const widths = await app.run(`${TOOLS}
    await until(() => $('.library') && looked() === 4, 30000);
    const widths = [];
    for (const word of ['Sherlock', 'Calculus', 'Adventures in', 'llustrations']) widths.push((await cover((await book(word)).id)).width);
    return widths;`);
  assert.equal(widths[0], 668);
  assert.ok(widths[1] > 540, `the first page of the pdf: ${widths[1]}`);
  assert.equal(widths[2], 540, 'the chosen cover');
  assert.equal(widths[3], 440, 'thin black lines on white, as wide as in the file');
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

// ---------- books from everywhere: what their files call a cover is often not one ----------
const pack = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, sum]);
};
// dot(x, y) = [r, g, b]
function png(width, height, dot) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) rows.set(dot(x, y), y * (width * 3 + 1) + 1 + x * 3);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), pack('IHDR', head), pack('IDAT', deflateSync(rows)), pack('IEND', Buffer.alloc(0))]);
}
const WHITE = [255, 255, 255];
const contents = png(600, 900, (x, y) => (y > 60 && y < 840 && y % 30 < 12 && x > 60 && x < 540 && x % 9 < 6 && !(x > 330 && x < 480) ? [20, 20, 20] : WHITE));
const blank = png(600, 900, () => WHITE);
const logo = png(64, 64, () => [200, 30, 30]);
const good = png(600, 900, (x, y) => (y > 200 && y < 700 && x > 100 && x < 500 ? [230, 180, 40] : [30, 70, 130]));

function epub(folder, title, cover, inside) {
  const page = (body) => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>-</title></head><body>${body}</body></html>`;
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['book.opf', `<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language>${cover ? '<meta name="cover" content="c"/>' : ''}</metadata>
      <manifest>${cover ? '<item id="c" href="c.png" media-type="image/png"/>' : ''}${inside ? '<item id="p" href="p.png" media-type="image/png"/>' : ''}<item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>`],
    ['a.xhtml', page(`${inside ? '<img src="p.png" alt=""/>' : ''}<p>It was a dark night.</p>`)],
    ...(cover ? [['c.png', cover]] : []),
    ...(inside ? [['p.png', inside]] : []),
  ];
  const file = path.join(folder, `${title}.epub`);
  writeFileSync(file, Buffer.concat(zip(files).map((part) => Buffer.from(part))));
  return file;
}

test('a contents page, a blank sheet and a logo are no covers', { timeout: 90000 }, async (t) => {
  const folder = tempDir(t);
  const app = await open(tempDir(t));
  const books = { Right: [good], Contents: [contents, good], Blank: [blank, good], Logo: [logo, good], Missing: [null, good], Nothing: [contents] };
  await app.add(...Object.entries(books).map(([title, pictures]) => epub(folder, title, ...pictures)));
  const colors = await app.run(`
    const colors = {};
    for (const { id, title, hasCover } of await core('books')) {
      const bytes = hasCover === false ? null : await core('book_cover', { id }).catch(() => null);
      if (!bytes) { colors[title] = null; continue; }
      const picture = await createImageBitmap(new Blob([bytes]));
      const ctx = new OffscreenCanvas(1, 1).getContext('2d');
      ctx.drawImage(picture, picture.width / 2, picture.height / 2, 1, 1, 0, 0, 1, 1);
      colors[title] = [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }
    return colors;`);
  for (const title of ['Right', 'Contents', 'Blank', 'Logo', 'Missing']) {
    assert.ok(colors[title]?.[0] > 200 && colors[title][2] < 90, `${title}: ${colors[title]}`);
  }
  assert.equal(colors.Nothing, null, 'the shelf draws a cover itself');
});
