// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a pen draws on the pages of a pdf, a djvu and a comic, and the lines hold on to their place
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { BOOKS, open, samples, tempDir } from './page.mjs';

// the numbers are parts of the page that is on the screen
const PEN = `const frame = () => {
    const stage = $('.reader-stage').getBoundingClientRect();
    return view().renderer.getContents().filter(({ doc }) => doc?.defaultView).map(({ doc }) => doc.defaultView.frameElement)
      .find((one) => { const box = one.getBoundingClientRect(); return box.width > 50 && box.left < stage.right - 5 && box.right > stage.left + 5; });
  };
  const draw = async (points, more = {}) => {
    const layer = await until(() => $('.pen-layer'));
    layer.setPointerCapture = () => {}; // there is no real pen here
    const box = frame().getBoundingClientRect();
    const send = (type, [x, y]) => layer.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', clientX: box.left + box.width * x, clientY: box.top + box.height * y, ...more }));
    send('pointerdown', points[0]); await sleep(30);
    for (const point of points.slice(1)) { send('pointermove', point); await sleep(15); }
    send('pointerup', points.at(-1)); await sleep(50);
  };
  const lines = () => [...(frame()?.contentDocument?.querySelectorAll('.maqros-ink path') ?? [])];
  const placeOf = (line) => { // parts of the page again
    const doc = frame().contentDocument.documentElement.getBoundingClientRect();
    const box = line.getBoundingClientRect(); const { innerWidth: w, innerHeight: h } = frame().contentWindow;
    return [box.left / w, box.top / h, box.right / w, box.bottom / h].map((part) => Math.round(part * 100) / 100);
  };
  const saved = async () => { const [book] = (await core('books')).filter((one) => location.href.includes(one.id)); return core('ink', { bookId: book.id }); };
  const count = (many) => until(async () => (await saved()).length === many && lines().length === many);
  const press = (key, more) => document.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === '+' ? 'Equal' : 'Key' + key.toUpperCase(), bubbles: true, ...more }));
`;
const near = (found, wanted, what) => found.forEach((part, i) => assert.ok(Math.abs(part - wanted[i]) <= 0.03, `${what}: ${found} is not ${wanted}`));

for (const [number, name] of [[3, 'pdf'], [4, 'djvu'], [5, 'cbz']]) {
  test(`lines of a pen stay on a page: ${name}`, { timeout: 90000 }, async (t) => {
    const app = await open(tempDir(t));
    await app.add(path.join(samples, BOOKS[number]));
    const [{ title }] = await app.run(`return await core('books')`);
    await app.read(title);
    const line = [0.2, 0.3, 0.6, 0.5];
    const place = await app.run(`${PEN} await until(() => frame()?.getBoundingClientRect().height > 100); await sleep(500);
      await more('Draw on the page');
      await draw([[0.2, 0.3], [0.4, 0.4], [0.6, 0.5]]); await count(1); return placeOf(lines()[0]);`);
    near(place, line, 'drawn');
    await app.run(`${PEN} await click('[aria-label="Marker"]'); await draw([[0.2, 0.7], [0.7, 0.7]]); await count(2);`);
    if (process.env.SHOTS) await app.run('await sleep(300)').then(() => app.screenshot(path.join(process.env.SHOTS, `ink-${name}.png`)));

    // a bigger page
    near(await app.run(`${PEN} const before = frame().getBoundingClientRect().width;
      press('+'); await until(() => frame().getBoundingClientRect().width > before * 1.05); await sleep(700);
      await until(() => lines().length === 2); return placeOf(lines()[0]);`), line, 'after zoom');

    // undo, the rubber, and a palm next to a pen
    await app.run(`${PEN} press('z', { ctrlKey: true }); await count(1); press('0'); await sleep(700);
      await click('[aria-label="Blue"]');
      await draw([[0.2, 0.8], [0.5, 0.8]], { pointerType: 'pen' }); await count(2);
      await draw([[0.2, 0.2], [0.5, 0.2]], { pointerType: 'touch', pointerId: 2 }); await sleep(200); await count(2);
      await click('[aria-label="Rubber"]'); byText('.pen-bar button', 'Whole line').click(); await draw([[0.35, 0.7], [0.35, 0.9]]); await count(1);
      // the rubbed line comes back and goes again
      press('z', { ctrlKey: true }); await count(2); press('z', { ctrlKey: true, shiftKey: true }); await count(1);
      // a frame has four corners, a straight line two points
      await click('[aria-label="Shapes"]'); await click('[aria-label="Frame"]'); await click('[aria-label="Thin"]'); await draw([[0.1, 0.1], [0.3, 0.15], [0.5, 0.2]]); await count(2);
      const frameOf = (await saved()).at(-1); if (frameOf.points.split(' ').length !== 16 || frameOf.width !== 16) throw new Error(JSON.stringify(frameOf));
      await click('[aria-label="Straight line"]'); await draw([[0.1, 0.6], [0.3, 0.65], [0.5, 0.6]]); await count(3);
      if ((await saved()).at(-1).points.split(' ').length !== 4) throw new Error('not straight');
      press('z', { ctrlKey: true }); press('z', { ctrlKey: true }); await count(1);
      await click('[aria-label="Rubber"]'); await click('[aria-label="Clean the page"]'); await count(0); await click('[aria-label="Take back the last line"]'); await count(1);`);

    // the lines are here after the book is opened again
    await app.run(`${PEN} press('Escape'); await until(() => !$('.pen-layer'));`);
    await app.toShelf();
    await app.read(title);
    near(await app.run(`${PEN} await until(() => lines().length === 1); await sleep(300);
      // a busy computer shows the page a bit later in its right size
      await until(() => placeOf(lines()[0]).every((side) => side <= 1)); return placeOf(lines()[0]);`), line, 'opened again');
    await app.run(`${PEN} await click('[aria-label="Contents and notes"]'); (await until(() => byText('.reader-panel button', 'Marks'))).click();
      await until(() => $('.drawn-pages button'));`);
    if (process.env.SHOTS && name === 'pdf') await app.run('await sleep(300)').then(() => app.screenshot(path.join(process.env.SHOTS, 'ink-list.png')));
    // the list of drawn pages leads back to the page
    await app.run(`${PEN} await view().goTo(8); await until(() => frame() && !lines().length); await sleep(300);
      $('.drawn-pages button').click(); await until(() => lines().length === 1);
      // the page is still zoomed, and it must not lie outside of the window
      const stage = $('.reader-stage').getBoundingClientRect(); const box = frame().getBoundingClientRect();
      if (Math.min(box.right, stage.right) - Math.max(box.left, stage.left) < stage.width / 4) throw new Error('the page is out of sight');`);
  });
}

test('a crooked line is evened out, cut by the rubber, moved, made bigger, copied and painted', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[3]));
  await app.read((await app.run(`return await core('books')`))[0].title);
  await app.run(`${PEN} await until(() => frame()?.getBoundingClientRect().height > 100); await sleep(500); await more('Draw on the page');
    const box = (one) => { const all = one.points.split(' ').map(Number); const xs = all.filter((_, i) => i % 2 === 0); const ys = all.filter((_, i) => i % 2); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
    const say = (what) => { throw new Error(what); };
    byText('.pen-bar button', 'Even out').click(); await sleep(50);
    await draw([[0.2, 0.3], [0.3, 0.31], [0.4, 0.295], [0.5, 0.31], [0.6, 0.3]]); await count(1);
    const [line] = await saved(); if (line.points.split(' ').length !== 4) say('not straight: ' + line.points);
    // the exact rubber leaves two pieces, and it is one step back
    await click('[aria-label="Rubber"]'); byText('.pen-bar button', 'Only here').click(); await sleep(50);
    await draw([[0.4, 0.28], [0.4, 0.33]]); await count(2);
    press('z', { ctrlKey: true }); await count(1);
    // a press takes the line, then it moves with the hand
    await click('[aria-label="Choose what is drawn"]'); await draw([[0.3, 0.303]]); await until(() => frame().contentDocument.querySelector('.maqros-chosen'));
    const before = box((await saved())[0]);
    await draw([[0.3, 0.303], [0.35, 0.4], [0.4, 0.4]]); await until(async () => box((await saved())[0])[0] - before[0] > 900); await count(1);
    const moved = box((await saved())[0]); if (Math.abs(moved[2] - moved[0] - before[2] + before[0]) > 3) say('another length: ' + moved);
    byText('.pen-bar button', 'Copy').click(); await count(2);
    await click('[aria-label="Green"]'); await until(async () => (await saved()).filter((one) => one.color === 'green').length === 1);
    // a corner of the frame makes it smaller
    const doc = frame().contentDocument.documentElement.getBoundingClientRect(); const { innerWidth: w, innerHeight: h } = frame().contentWindow;
    const corner = frame().contentDocument.querySelectorAll('.maqros-chosen circle')[2].getBoundingClientRect();
    const from = [(corner.left + corner.width / 2) / w, (corner.top + corner.height / 2) / h];
    const wide = (one) => box(one)[2] - box(one)[0];
    await draw([from, [from[0] - 0.1, from[1]], [from[0] - 0.2, from[1]]]); await until(async () => (await saved()).some((one) => one.color === 'green' && wide(one) < 2600));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); await count(1);
    if ((await saved())[0].color === 'green') say('the wrong line was deleted');`);
});

// a high window shows one page of a pair. the other one is ready and hidden at the same place, and took the line
test('a line comes on the page that is seen, on a phone', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[3]));
  await app.read((await app.run(`return await core('books')`))[0].title);
  await app.run(`${PEN} await until(() => frame()?.getBoundingClientRect().height > 100); await more('Draw on the page');`);
  await app.resize(400, 860);
  await app.run(`await until(() => innerWidth < 460); await sleep(500)`);
  for (const [i, page] of [8, 9, 10].entries()) {
    const found = await app.run(`${PEN} await view().goTo(arguments[0]); await sleep(1200); await draw([[0.2, 0.3], [0.6, 0.5]]);
      await until(async () => (await saved()).length === arguments[1]); await sleep(200);
      return [getComputedStyle(frame()).visibility, lines().length, view().renderer.index];`, page, i + 1);
    assert.deepEqual(found, ['visible', 1, page]);
  }
  // every button of the pen can be pressed, in the longest language too
  for (const language of ['en', 'ru', 'kk']) {
    await app.run(`window.old = true; localStorage.setItem('language', arguments[0]); setTimeout(() => location.reload(), 50);`, language);
    await sleep(400);
    await app.run(`${PEN} await until(() => !window.old && $('.reader-stage') && view()?.renderer && frame()?.getBoundingClientRect().height > 100, 15000); await sleep(500); press('p'); await until(() => $('.pen-bar'));`);
    const lost = await app.run(`const bad = []; for (let i = 0; i < 6; i++) { $$('.pen-row')[0].querySelectorAll('button')[i].click(); await sleep(80);
      for (const one of $$('.pen-bar button, .pen-bar label')) { const box = one.getBoundingClientRect(); const at = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
        if (box.left < 0 || box.right > innerWidth || !one.contains(at) || one.scrollWidth > one.clientWidth + 1) bad.push(i + ' ' + (one.getAttribute('aria-label') ?? one.textContent)); } } return bad;`);
    assert.deepEqual(lost, [], language);
  }
});

test('a flowing book has no pen', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[0]));
  await app.read((await app.run(`return await core('books')`))[0].title);
  assert.equal(await app.run(`await click('.reader-bar [aria-label="More"]');
    const rows = () => $$('.popover-menu button span').map((row) => row.firstChild.textContent); await until(() => rows().includes('Cut out a picture')); return rows().includes('Draw on the page')`), false);
});
