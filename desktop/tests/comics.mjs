// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// manga and comics: the direction, pictures over two pages, the strip, and what a series remembers
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { makeTar, makeZip } from './bombs.mjs';
import { open, samples as SAMPLES, tempDir } from './page.mjs';

// a picture of one color with a dark frame and a line for every 100 px, so its place is seen
function png(width, height, color) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dark = x < 4 || y < 4 || x > width - 5 || y > height - 5 || (y % 100 < 3 && x < 120);
      rows.set(dark ? [40, 40, 40] : color, y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const COLORS = [[230, 120, 120], [240, 190, 110], [225, 225, 120], [140, 205, 140], [130, 180, 230], [180, 150, 225], [225, 150, 200], [170, 170, 170]];
// sizes = [[width, height]] of the pages
const pagesOf = (sizes) => sizes.map(([width, height], i) => ({ name: `${String(i + 1).padStart(3, '0')}.png`, data: png(width, height, COLORS[i % COLORS.length]) }));
// a scan as many people save it: every page of the pdf is one picture. direction = as in the preferences of the file
function pdfOf(sizes, direction, paint) {
  const objects = [`<</Type/Catalog/Pages 2 0 R${direction ? `/ViewerPreferences<</Direction/${direction}>>` : ''}>>`, `<</Type/Pages/Count ${sizes.length}/Kids[${sizes.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`];
  sizes.forEach(([width, height], i) => {
    const rows = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set(paint(x, y, width, height, i), (y * width + x) * 3);
    const drawing = `q ${width} 0 0 ${height} 0 0 cm /P Do Q`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]/Contents ${4 + i * 3} 0 R/Resources<</XObject<</P ${5 + i * 3} 0 R>>>>>>`,
      [`<</Length ${drawing.length}>>`, Buffer.from(drawing)],
      [`<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode`, zlib.deflateSync(rows)]);
  });
  const parts = [Buffer.from('%PDF-1.7\n')];
  const places = [];
  let size = parts[0].length;
  const put = (part) => { parts.push(part); size += part.length; };
  objects.forEach((object, i) => {
    places.push(size);
    const [head, data] = [object].flat();
    const said = data && !head.includes('/Length') ? `${head}/Length ${data.length}>>` : head;
    put(Buffer.from(`${i + 1} 0 obj\n${said}\n`));
    if (data) put(Buffer.concat([Buffer.from('stream\n'), data, Buffer.from('\nendstream\n')]));
    put(Buffer.from('endobj\n'));
  });
  const start = size;
  put(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((place) => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`));
  return Buffer.concat(parts);
}
// a white margin, and frames with black and gray places
const drawManga = (x, y, width, height, i) => {
  if (x < 40 || y < 50 || x > width - 40 || y > height - 50) return [255, 255, 255];
  const frame = Math.floor(x / 190) + Math.floor(y / 230) + i;
  return frame % 3 === 0 ? [25, 25, 25] : frame % 3 === 1 ? [150, 150, 150] : [255, 255, 255];
};
const drawText = (x, y, width, height) => (x > 60 && x < width - 60 && y > 70 && y < height - 70 && y % 16 < 7 && x % 4 < 2 ? [30, 30, 30] : [238, 226, 200]);
const infoOf = (text) => ({ name: 'ComicInfo.xml', data: Buffer.from(`<?xml version="1.0"?><ComicInfo>${text}</ComicInfo>`) });

function save(dir, name, files) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, name.endsWith('.cbt') ? makeTar(files) : makeZip(files));
  return file;
}

const shot = (app, name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, `${name}.png`));

const HELP = `
  const now = () => view().lastLocation.section.current;
  // pages on the screen from the left to the right
  const shown = () => view().renderer.getContents().map(({ doc }) => doc?.defaultView?.frameElement.getBoundingClientRect()).filter((box) => box?.width);
  const press = (key) => document.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
  const pick = async (text) => { if (!$('.popover')) await click('.reader-bar [aria-label="Text and page settings"]');
    (await until(() => byText('.popover .segmented button', text))).click(); await sleep(50); await until(() => $('.reader input[type=range]:not(:disabled)') && view()?.lastLocation); };
  const box = () => view().renderer;
  const calm = async () => { for (let last = -1, same = 0; same < 10; await sleep(20)) { same = box().scrollTop === last ? same + 1 : 0; last = box().scrollTop; } await sleep(350); };
`;

test('a manga goes from right to left, and the next volume too', async (t) => {
  const dir = tempDir(t);
  const app = await open(dir);
  const manga = (number) => infoOf(`<Series>Blade</Series><Number>${number}</Number><Writer>Some Author</Writer><Manga>YesAndRightToLeft</Manga>`);
  const wide = [[600, 900], [610, 900], [620, 900], [1200, 900], [650, 900], [660, 900]]; // different, so a page can be recognized
  await app.add(save(dir, 'v1.cbz', [...pagesOf(wide), manga(1)]), save(dir, 'v2.cbt', [...pagesOf(wide), manga(2)]));
  assert.deepEqual((await app.run('return titles();')).sort(), ['Blade 1', 'Blade 2']);
  await app.read('Blade 1');
  const seen = await app.run(`${HELP}
    const places = [now()];
    for (let i = 0; i < 3; i++) { const before = now(); press('ArrowLeft'); await until(() => now() !== before); places.push([now(), shown().length]); }
    press('ArrowRight'); await until(() => now() < 4);
    return places;`);
  t.diagnostic(JSON.stringify(seen));
  assert.equal(seen[0], 0);
  assert.deepEqual(seen.slice(1), [[1, 2], [3, 1], [4, 2]], 'two pages, the wide one alone, two pages');
  await app.run(`${HELP} press('ArrowRight'); await until(() => now() === 2 && shown().length === 2);`);
  await shot(app, 'comic-rtl');

  const widths = await app.run(`return view().renderer.getContents().map(({ doc }) => doc.querySelector('img').naturalWidth);`);
  assert.deepEqual(widths, [620, 610], 'the third page is to the left of the second one');
  // the reader wants it the other way, the next volume knows it, although the library did not write down the series yet
  await app.run(`${HELP} await pick('Left to right'); await until(() => view().book.dir === 'ltr'); await click('.reader-stage');`);
  await app.toShelf();
  await app.read('Blade 2');
  assert.equal(await app.run('return view().book.dir;'), 'ltr');
  await app.toShelf();
  const books = await app.run(`await until(async () => (await core('books')).every((book) => book.series), 20000); return core('books');`);
  assert.deepEqual(books.map(({ series, author }) => [series, author]), [['Blade', 'Some Author'], ['Blade', 'Some Author']]);
});

test('a webtoon is one long strip', async (t) => {
  const dir = tempDir(t);
  const app = await open(dir);
  const sizes = Array.from({ length: 30 }, (_, i) => [600, 1200 + (i % 4) * 400]);
  await app.add(save(dir, 'Tower.cbz', pagesOf(sizes)));
  await app.read('Tower');
  await app.run(`${HELP} await pick('Strip'); await until(() => box().isStrip); await sleep(700);`);
  await shot(app, 'comic-strip-settings');

  const strip = await app.run(`${HELP}
    const out = {};
    press('PageDown'); await calm();
    out.first = { index: now(), top: box().scrollTop, screen: box().clientHeight };
    for (let i = 0; i < 6; i++) { press(' '); await calm(); }
    out.later = { index: now(), cfi: view().lastLocation.cfi };
    // no holes and no jump: every page begins where the last one ends
    const boxes = shown().sort((a, b) => a.top - b.top);
    out.gaps = boxes.slice(1).map((one, i) => Math.round((one.top - boxes[i].bottom) * 10) / 10);
    await view().goTo(20); await calm();
    out.jump = { index: now(), offset: Math.min(...shown().map(({ top }) => Math.abs(top - box().getBoundingClientRect().top))), open: shown().length };
    // scrolling up: pages above get their heights, the picture under the eyes must not move
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      const page = view().renderer.getContents().find(({ index }) => index === now());
      const before = page?.doc.defaultView?.frameElement.getBoundingClientRect().top;
      box().scrollTop -= 120; await sleep(30);
      const after = page?.doc.defaultView?.frameElement?.getBoundingClientRect().top;
      if (after !== undefined && before !== undefined) worst = Math.max(worst, Math.abs(after - before - 120));
    }
    await calm();
    out.worst = worst;
    out.end = { index: now(), cfi: view().lastLocation.cfi };
    return out;`);
  t.diagnostic(JSON.stringify(strip));
  assert.equal(strip.first.index, 0);
  assert.ok(Math.abs(strip.first.top - strip.first.screen * 0.85) < 3);
  assert.ok(strip.later.index > 0);
  assert.ok(strip.gaps.every((gap) => Math.abs(gap) <= 0.1), 'pages touch each other');
  assert.equal(strip.jump.index, 20);
  assert.ok(strip.jump.offset < 1.5);
  assert.ok(strip.jump.open < 12, 'far pages are not kept');
  assert.ok(strip.worst < 2, 'the strip does not jump');
  assert.match(strip.end.cfi, /@0:[\d.]+\)$/);
  await shot(app, 'comic-strip');

  // the place inside of the page is found again, also with another size
  await sleep(1000);
  await app.toShelf();
  await app.read('Tower');
  const again = await app.run(`${HELP} await calm(); const here = view().lastLocation.cfi; const wide = shown()[0].width;
    await pick('Width'); await calm(); return { strip: box().isStrip, here, zoomed: view().lastLocation.cfi, wide, now: shown()[0].width };`);
  t.diagnostic(JSON.stringify(again));
  const [page, part] = placeOf(strip.end.cfi);
  for (const cfi of [again.here, again.zoomed]) {
    assert.equal(placeOf(cfi)[0], page);
    assert.ok(Math.abs(placeOf(cfi)[1] - part) < 0.4);
  }
  assert.ok(again.strip && again.now > again.wide);
  // the last page
  const last = await app.run(`${HELP} await view().goTo(29); await calm(); for (let i = 0; i < 5; i++) { press('PageDown'); await calm(); }
    return { index: now(), rest: box().scrollHeight - box().clientHeight - box().scrollTop };`);
  assert.equal(last.index, 29);
  assert.ok(last.rest < 2);
});

test('a manga saved as a pdf is found by its pictures, a scan of a book is not', async (t) => {
  const dir = tempDir(t);
  const app = await open(dir);
  const write = (name, data) => { fs.writeFileSync(path.join(dir, name), data); return path.join(dir, name); };
  const sizes = [[600, 900], [600, 900], [600, 900], [1200, 900], [600, 900], [600, 900], [600, 900], [600, 900]];
  await app.add(write('Ronin.pdf', pdfOf(sizes, 'R2L', drawManga)), write('Herbarium.pdf', pdfOf(Array(6).fill([600, 900]), '', drawText)));

  await app.read('Herbarium');
  const scan = await app.run(`const out = { print: Boolean($('.reader-print')), dir: view().book.dir };
    await click('.reader-bar [aria-label="Text and page settings"]');
    return { ...out, on: (await until(() => byText('.popover label', 'It is a comic or a manga'))).querySelector('input').checked };`);
  assert.deepEqual(scan, { print: true, dir: 'ltr', on: false });
  await app.toShelf();

  await app.read('Ronin');
  const manga = await app.run(`${HELP} const out = { print: Boolean($('.reader-print')), dir: view().book.dir, places: [now()] };
    for (let i = 0; i < 3; i++) { const before = now(); press('ArrowLeft'); await until(() => now() !== before); out.places.push([now(), shown().length]); }
    return out;`);
  assert.deepEqual(manga, { print: false, dir: 'rtl', places: [0, [1, 2], [3, 1], [4, 2]] });
  await shot(app, 'pdf-manga');

  // the strip draws sharp pages, without the margins when the reader does not want them
  const strip = await app.run(`${HELP} await pick('Strip'); await until(() => box().isStrip); await calm();
    const sharp = () => view().renderer.getContents().map(({ doc }) => doc.querySelector('canvas')?.width);
    const sizes = () => shown().map(({ width, height }) => Math.round((height / width) * 100) / 100);
    await until(() => sharp()[0]);
    const out = { column: Math.round(shown()[0].width * devicePixelRatio), sharp: sharp()[0], before: sizes()[0] };
    const label = byText('.popover label', 'Cut empty margins'); label.click();
    await until(() => Math.abs(shown()[0].width * devicePixelRatio - out.column) > 20); await calm();
    await until(() => Math.abs(sharp()[0] - shown()[0].width * devicePixelRatio) < 3);
    const boxes = shown().sort((a, b) => a.top - b.top);
    return { ...out, cut: Math.round(shown()[0].width * devicePixelRatio), overlap: boxes[1].top < boxes[0].bottom };`);
  t.diagnostic(JSON.stringify(strip));
  assert.ok(Math.abs(strip.sharp - strip.column) < 3);
  assert.equal(strip.before, 1.5);
  assert.ok(strip.cut > strip.column * 1.08, 'the page is bigger without its margins');
  assert.ok(strip.overlap);
  await shot(app, 'pdf-strip');

  // the reader says it is a usual pdf
  await app.run(`${HELP} byText('.popover label', 'It is a comic or a manga').click(); await until(() => $('.reader-print'));`);
});

test('real files: a book and a scan are not comics', { skip: !fs.existsSync(SAMPLES) }, async (t) => {
  const dir = tempDir(t);
  const app = await open(dir);
  await app.add(path.join(SAMPLES, 'calculus-made-easy.pdf'), path.join(SAMPLES, 'foundations-of-geometry.djvu'));
  for (const title of await app.run('return titles();')) {
    await app.read(title);
    assert.equal(await app.run(`return Boolean($('.reader-print'));`), true, title);
    await app.toShelf();
  }
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function placeOf(cfi) {
  const [, step, part] = /^epubcfi\(\/6\/(\d+)!?.*?@0:([\d.]+)\)$/.exec(cfi) ?? [];
  return [Number(step), Number(part)];
}
