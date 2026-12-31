// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/marks.mjs, a quote is a marker, a line, a wave or struck out, in a book and in a pdf
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const FILES = { epub: ['alice-in-wonderland.epub', 'Alice'], pdf: ['calculus-made-easy.pdf', 'Calculus'] };

for (const [format, [file, word]] of Object.entries(FILES)) {
  test(`marks in ${format}`, { timeout: 90000 }, async (t) => {
    const app = await open(tempDir(t));
    const shot = async (name) => process.env.SHOTS && app.run('await sleep(400)').then(() => app.screenshot(path.join(process.env.SHOTS, `marks-${format}-${name}.png`)));
    await app.add(path.join(samples, file));
    await app.run(`window.old = true; localStorage.setItem('look', JSON.stringify({ ...JSON.parse(localStorage.getItem('look') ?? '{}'), theme: 'glass', mode: 'dark' })); setTimeout(() => location.reload(), 50);`);
    await sleep(400);
    await app.run(`await until(() => !window.old && $('.shelf-grid, .showcase, .library a'))`);
    await app.read(await app.run(`return (await core('books')).find(({ title }) => title.includes(arguments[0])).title`, word));
    await app.resize(420, 860);
    await app.run(`await sleep(600); await view().goToFraction(0.3); await sleep(900);`);
    assert.ok(await app.select());
    await shot('menu');
    const saved = `(await core('notes', { bookId: null }))[0]`;
    // a book has drawings over the text, a pdf has painted letters. mark() = the document and the middle of the mark in it
    const FIND = `
      const mark = () => {
        for (const { doc, overlayer } of view().renderer.getContents()) {
          const painted = [...(doc.defaultView.CSS.highlights ?? [])].find(([name, ranges]) => name.endsWith('orange') && ranges.size);
          const drawing = overlayer?.element.firstElementChild;
          if (!painted && !drawing) continue;
          const frame = painted ? { left: 0, top: 0 } : doc.defaultView.frameElement.getBoundingClientRect();
          const { left, top, width, height } = (painted ? [...painted[1]][0] : drawing).getBoundingClientRect();
          return { doc, x: left - frame.left + width / 2, y: top - frame.top + height / 2 };
        }
      };
      const drawn = () => view().renderer.getContents().map(({ doc, overlayer }) => (overlayer?.element.innerHTML ?? '')
        + [...(doc.defaultView.CSS.highlights ?? [])].filter(([, ranges]) => ranges.size).map(([name]) => name).join(' ')).join('');`;
    await app.run(`${FIND} await click('.selection-menu .dots:not(.style-dots) button:nth-child(5)'); await until(async () => ${saved}); await until(mark); await sleep(500); // the selection is let go by then
      const { doc, x, y } = mark();
      doc.getSelection().removeAllRanges();
      const target = doc.elementFromPoint(x, y) ?? doc.body;
      for (const type of ['pointerdown', 'pointerup']) target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y }));
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));`);
    await app.run(`await until(() => $('.note-peek')); await sleep(300);`);
    await shot('peek');
    const inside = await app.run(`const { left, right, top, bottom } = $('.note-peek').getBoundingClientRect(); return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;`);
    assert.ok(inside, 'the window is on the screen');
    const free = `return $$('.note-peek button').every((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return one.contains(document.elementFromPoint(left + width / 2, top + height / 2)); })`;
    assert.ok(await app.run(free), 'nothing lies over its buttons');
    const drawn = {};
    for (const [i, style] of [[1, 'line'], [2, 'wave'], [3, 'strike'], [0, null]]) {
      drawn[style] = await app.run(`${FIND} $$('.note-peek .style-dots button')[${i}].click(); await until(async () => (${saved}.style ?? null) === ${JSON.stringify(style)}); await sleep(200);
        return drawn();`);
      await shot(style ?? 'marker');
    }
    assert.equal(new Set(Object.values(drawn)).size, 4, 'every style looks in its own way');
    assert.match(drawn.wave, /<path|wave-orange/);
    assert.match(drawn.line, /<rect|line-orange/);
    assert.equal((await app.run(`return ${saved}`)).color, 'orange');
    assert.equal((await app.run(`return (await core('notes', { bookId: null })).length`)), 1);
  });
}
