// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/picture.mjs
// a picture of a book on the whole window. SHOTS=<folder> keeps how it looks
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { makeZip } from './bombs.mjs';
import { open, tempDir } from './page.mjs';

const scheme = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100" role="img"><style>.box { fill: none; stroke: rgb(0, 90, 160) }</style>
  <rect class="box" x="10" y="20" width="70" height="40"/><rect class="box" x="120" y="20" width="70" height="40"/><path d="M80 40h40" stroke="black"/><text x="14" y="44" font-size="7">small letters</text></svg>`;
// 60 x 40 red points, the type in the book is a lie
const bmp = (() => {
  const [width, height] = [60, 40];
  const file = Buffer.alloc(54 + width * height * 3);
  file.write('BM');
  file.writeUInt32LE(file.length, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(width, 18);
  file.writeInt32LE(height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  for (let at = 54; at < file.length; at += 3) file.writeUIntBE(0x0000ff, at, 3);
  return file;
})();
const page = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><h1>Pictures</h1>
<p style="text-align:center"><img id="photo" src="photo.png" alt="A red square"/></p>
<p style="text-align:center">${scheme}</p>
<p><a href="#photo"><img id="linked" src="photo.png" alt=""/></a> <img id="tiny" src="photo.png" width="12" height="8" alt=""/> The end of the page.</p></body></html>`;
const epub = makeZip(Object.entries({
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  'book.opf': `<package version="3.0" xmlns="http://www.idpf.org/2007/opf" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">pictures</dc:identifier><dc:title>Pictures</dc:title><dc:language>en</dc:language></metadata>
    <manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml" properties="svg"/><item id="photo" href="photo.png" media-type="image/png"/></manifest><spine><itemref idref="one"/></spine></package>`,
  'one.xhtml': page,
  'photo.png': bmp,
}).map(([name, data]) => ({ name, data: Buffer.from(data) })));

test('a picture opens on the whole window', { timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'pictures.epub');
  fs.writeFileSync(file, epub);
  const app = await open(dir);
  const shot = async (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, `${name}.png`));
  await app.add(file);
  await app.read('Pictures');
  const HELP = `
    const doc = () => view().renderer.getContents()[0].doc;
    const press = (selector, type = 'mouse') => {
      const target = doc().querySelector(selector); const box = target.getBoundingClientRect(); const Pointer = doc().defaultView.PointerEvent;
      const about = { bubbles: true, cancelable: true, view: doc().defaultView, pointerType: type, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
      for (const name of ['pointerdown', 'pointerup', 'click']) target.dispatchEvent(new Pointer(name, about));
    };
    const shown = async () => { const img = await until(() => $('.picture-view img')); await until(() => img.complete && img.style.width); return img; };
    const button = (label) => $('.picture-bar [aria-label="' + label + '"]');
  `;
  const run = (js, ...args) => app.run(HELP + js, ...args);
  await run(`await until(() => doc().querySelector('#photo').naturalWidth);`);

  // a link and a tiny picture are not opened
  await run(`press('#tiny'); press('#linked'); await sleep(400);`);
  assert.equal(await run(`return Boolean($('.picture-view'));`), false);

  // a photo: twice its size, zoom with the button, the wheel keeps the point under the mouse, it can't leave the window
  await run(`press('#photo');`);
  const first = await run(`const img = await shown(); return { width: img.offsetWidth, alt: img.alt, focus: $('.picture-view').contains(document.activeElement) || document.activeElement === $('.picture-view') };`);
  assert.deepEqual(first, { width: 120, alt: 'A red square', focus: true });
  await shot('picture-small');
  assert.equal(await run(`button('Bigger').click(); return (await shown()).offsetWidth;`), 168);
  const wheel = await run(`const img = await shown(); const before = img.getBoundingClientRect(); const at = { clientX: before.right - 10, clientY: before.top + 10 };
    img.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120, ...at }));
    const after = img.getBoundingClientRect(); return { grew: after.width > before.width, middle: Math.abs(after.left + after.width / 2 - innerWidth / 2) };`);
  assert.ok(wheel.grew && wheel.middle < 1, JSON.stringify(wheel)); // it still fits, so it stays in the middle
  // a click beside it closes, the book stays on its page, and the keys go to the book again
  await run(`const whole = $('.picture-view'); const at = { bubbles: true, pointerId: 1, clientX: 5, clientY: 5, button: 0 };
    whole.setPointerCapture = () => {}; whole.dispatchEvent(new PointerEvent('pointerdown', at)); whole.dispatchEvent(new PointerEvent('pointerup', at)); await until(() => !$('.picture-view'));`);

  // a drawing fills the window, keeps the colors of its style, and becomes a file of its own
  await run(`press('svg', 'touch');`);
  const drawing = await run(`const img = await shown(); const text = await (await fetch(img.src)).text(); return { width: img.offsetWidth, wide: innerWidth, text };`);
  assert.ok(drawing.width > drawing.wide * 0.9, JSON.stringify(drawing.width));
  assert.match(drawing.text, /stroke:\s?rgb\(0, 90, 160\)/);
  await shot('picture-scheme');
  // two quick taps at a corner make it bigger, then the hand moves it to its end
  const near = await run(`const img = await shown(); const whole = $('.picture-view'); whole.setPointerCapture = () => {};
    const send = (name, x, y, id = 1) => img.dispatchEvent(new PointerEvent(name, { bubbles: true, pointerId: id, clientX: x, clientY: y }));
    const start = img.offsetWidth;
    for (let i = 0; i < 2; i += 1) { send('pointerdown', 200, 300); send('pointerup', 200, 300); }
    const zoomed = img.offsetWidth / start;
    send('pointerdown', 200, 300); send('pointermove', 5000, 300); send('pointerup', 5000, 300);
    const left = Math.round(img.getBoundingClientRect().left);
    // two fingers go away from each other
    send('pointerdown', 300, 300, 1); send('pointerdown', 400, 300, 2); send('pointermove', 200, 300, 1); send('pointermove', 500, 300, 2);
    send('pointerup', 200, 300, 1); send('pointerup', 500, 300, 2);
    return { zoomed, left, pinched: img.offsetWidth / start };`);
  assert.ok(Math.abs(near.zoomed - 2.5) < 0.01 && near.left === 0, JSON.stringify(near));
  assert.ok(near.pinched > 5, JSON.stringify(near));
  await shot('picture-zoomed');

  // copy: the clipboard of this invisible screen gets the picture
  await run(`button('Copy').click(); await until(() => $('.picture-note').innerText);`);
  await shot('picture-copied');
  assert.equal(await run(`return $('.picture-note').innerText;`), 'Copied');

  // Escape closes only the picture
  await run(`$('.picture-view').dispatchEvent(new Event('cancel', { cancelable: true })); await until(() => !$('.picture-view'));`);
  assert.match(await run(`return location.pathname;`), /^\/read\//);

  await app.resize(420, 800);
  await run(`await sleep(500); press('svg', 'touch'); await shown();`);
  await shot('picture-phone');
  await run(`document.documentElement.dataset.eink = ''; await sleep(100);`);
  await shot('picture-eink');
});

// a picture that needs a bit more than the rest of the page gets smaller, and one that needs much more goes to the next page
test('a picture leaves no hole on the page before it', { timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'holes.epub');
  const text = (height) => `<div style="height:${height}vh">Some text</div>`;
  const drawing = (id) => `<figure id="${id}" style="margin:0"><img src="photo.png" alt="" style="height:60vh;width:50%"/><figcaption>Words</figcaption></figure>`;
  const body = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body>${text(50)}${drawing('near')}<div style="break-before:column">${text(80)}</div>${drawing('far')}</body></html>`;
  fs.writeFileSync(file, makeZip(Object.entries({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'book.opf': `<package version="3.0" xmlns="http://www.idpf.org/2007/opf" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">holes</dc:identifier><dc:title>Holes</dc:title><dc:language>en</dc:language></metadata>
    <manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/><item id="photo" href="photo.png" media-type="image/png"/></manifest><spine><itemref idref="one"/></spine></package>`,
    'one.xhtml': body,
    'photo.png': bmp,
  }).map(([name, data]) => ({ name, data: Buffer.from(data) }))));
  const app = await open(dir);
  await app.add(file);
  await app.read('Holes');
  const seen = await app.run(`await sleep(600); const doc = view().renderer.getContents()[0].doc; const high = doc.documentElement.clientHeight;
    return ['near', 'far'].map((id) => { const figure = doc.getElementById(id); const box = figure.getBoundingClientRect(); const before = [...figure.previousElementSibling.getClientRects()].pop();
      return { samePage: Math.abs(box.left - before.left) < 5, inside: box.bottom <= high + 1, part: figure.firstChild.getBoundingClientRect().height / high }; });`);
  assert.ok(seen[0].samePage && seen[0].inside && seen[0].part > 0.35 && seen[0].part < 0.6, JSON.stringify(seen));
  assert.ok(!seen[1].samePage && Math.abs(seen[1].part - 0.6) < 0.02, JSON.stringify(seen));
});
