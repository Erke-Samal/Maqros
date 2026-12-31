// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import '../public/foliate-js/vendor/pdfjs/pdf.mjs';
import { bodySize, joinRuns, pageBlocks } from '../public/pdf-layout.js';
import { readPage } from '../public/pdf-text.js';
import { findQuote } from '../public/quote.js';

const font = { name: 'Test' };
const line = (text, y, x0 = 50, x1 = 400) => ({ text, x0, x1, y, size: 10, font });
const page = (...items) => ({ width: 450, height: 700, items, graphics: [] });
const textOf = (block) => block.runs.map((run) => run.text ?? '*').join('').trim();

test('lines become paragraphs, a new one begins with an indent', () => {
  const blocks = pageBlocks(page(
    line('It was a long day and nobody wanted to go out-', 100), line('side again before the evening came', 112),
    line('because of rain.', 124, 50, 130),
    line('The next day was better than all the days', 136, 65), line('before it, and the sun was high.', 148),
  ));
  assert.deepEqual(blocks.map(textOf), [
    'It was a long day and nobody wanted to go outside again before the evening came because of rain.',
    'The next day was better than all the days before it, and the sun was high.',
  ]);
});

test('two columns are read one after another', () => {
  const rows = Array.from({ length: 10 }, (_, i) => [line(`left${i}`, 100 + i * 12, 50, 215), line(`right${i}`, 100 + i * 12, 235, 400)]);
  const text = pageBlocks(page(...rows.flat())).map(textOf).join(' ');
  assert.ok(text.indexOf('left9') < text.indexOf('right0'), text);
});

test('a root and a fraction inside a line become pictures and are not lost', () => {
  const item = (text, y, x0, x1, size = 10) => ({ text, x0, x1, y, size, font });
  const rule = (x0, x1, y) => ({ x0, x1, top: y, bottom: y + 0.4 });
  const blocks = pageBlocks({
    ...page(line('Let the side of the square be equal to a', 100, 50, 240), item('x', 100, 250, 256), item('and to the other', 100, 262, 335),
      item('1', 96, 342, 346, 7), item('60', 104, 340, 348, 7), item('of it.', 100, 353, 380)),
    graphics: [rule(250, 256, 92), rule(340, 348, 97.6)],
  });
  assert.deepEqual(blocks.map(textOf), ['Let the side of the square be equal to a* and to the other * of it.']);
});

// parts of a line: [text, x0, x1, y?, size?, font?]
const row = (y, ...parts) => parts.map(([text, x0, x1, at = y, size = 12, name = 'Test']) => ({ text, x0, x1, y: at, size, font: { name } }));
const rule = (x0, x1, y) => ({ x0, x1, top: y, bottom: y + 0.4 });
const cutsOf = (blocks) => blocks.flatMap((block) => block.cut ?? block.runs.flatMap((run) => run.cut ?? []));
const covers = (cut, x0, x1, y) => cut.x <= x0 && cut.x + cut.width >= x1 && cut.y <= y && cut.y + cut.height >= y;

test('a root is found when its letters are written together with what comes after them', () => {
  const blocks = pageBlocks({
    ...page(...row(100, ['The new height is then equal to', 20, 200], ['√', 202, 212, 92], ['32361 = 179 which is a little less', 212, 390])),
    graphics: [rule(212, 243, 91.8)],
  });
  assert.deepEqual(blocks.map(textOf), ['The new height is then equal to * = 179 which is a little less']);
  assert.ok(covers(cutsOf(blocks)[0], 202, 243, 92));
});

test('a root that no rule understands makes the whole line a picture', () => {
  const words = ['The current that is given by all the cells is equal to', 20, 300];
  const blocks = pageBlocks({ // the line of the root goes far past its letters
    ...page(...row(100, words, ['√', 302, 312, 92], ['x', 312, 318], ['and', 340, 360]), line('Then the next line of this text is usual.', 130, 20, 300)),
    graphics: [rule(312, 335, 91.8)],
  });
  assert.ok(cutsOf(blocks).some((cut) => covers(cut, 302, 335, 92)), JSON.stringify(blocks));
  assert.equal(textOf(blocks.at(-1)), 'Then the next line of this text is usual.');
});

test('a line under words is not a formula', () => {
  const blocks = pageBlocks({ ...page(...row(100, ['Read the book', 20, 100], ['about the sea', 104, 180], ['before the summer.', 184, 300])), graphics: [rule(104, 180, 102)] });
  assert.deepEqual(blocks.map(textOf), ['Read the book about the sea before the summer.']);
});

test('the lower half of a fraction is not the number of a page', () => {
  const sheet = (number) => ({
    ...page(line('Some text of this page', 100), line('and some more of it', 115), line('and more', 130), ...row(400, ['It is equal to', 20, 100], ['x', 104, 116, 392], [`${number}a`, 104, 116, 408], ['of all the money', 120, 220])),
    graphics: [rule(104, 116, 396.5)],
  });
  const blocks = pageBlocks(sheet(4), { near: [{ page: sheet(5), distance: 1 }] });
  assert.ok(cutsOf(blocks).some((cut) => covers(cut, 104, 116, 408)), JSON.stringify(blocks));
});

test('a root that is only a drawn line is not lost', async () => {
  // "a√x" where the sign is one stroke, as some programs make it
  const draw = 'BT /F 12 Tf 40 500 Td (So the side of this square is equal to a) Tj ET 0.6 w 249 504 m 251 505 l 254 497 l 258 511 l 268 511 l S '
    + 'BT /F 12 Tf 260 500 Td (x) Tj ET BT /F 12 Tf 274 500 Td (and not to the other one.) Tj ET';
  const pdf = ['%PDF-1.4', '1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj', '2 0 obj <</Type/Pages/Kids[3 0 R]/Count 1>> endobj',
    '3 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 450 700]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>> endobj',
    `4 0 obj <</Length ${draw.length}>> stream\n${draw}\nendstream endobj`, '5 0 obj <</Type/Font/Subtype/Type1/BaseFont/Helvetica>> endobj',
    'trailer <</Root 1 0 R>>'].join('\n');
  const { getDocument, OPS } = globalThis.pdfjsLib;
  const file = await getDocument({ data: new TextEncoder().encode(pdf), verbosity: 0 }).promise;
  const blocks = pageBlocks(await readPage(await file.getPage(1), OPS));
  assert.deepEqual(blocks.map(textOf), ['So the side of this square is equal to a * and not to the other one.']);
  assert.ok(covers(cutsOf(blocks)[0], 249, 268, 200 - 5), JSON.stringify(cutsOf(blocks)));
  await file.destroy?.();
});

test('a hyphen stays where the word has one', () => {
  const join = (a, b, keep) => joinRuns([{ text: a }], [{ text: b }], keep).map((run) => run.text).join('');
  assert.equal(join('a won-', 'derful day'), 'a wonderful day');
  assert.equal(join('a well-', 'known man'.trim(), (word) => word === 'well-known'), 'a well-known man');
  assert.equal(join('in 1914-', '1918'), 'in 1914-1918');
});

test('a quote is found without spaces, hyphens and ligatures', () => {
  const text = 'thefirstofficewasthefirstoffice';
  assert.deepEqual(findQuote(text, 'The ﬁrst of-\nfice'), [0, 14]);
  assert.deepEqual(findQuote(text, 'first office', 20), [20, 31]);
  assert.equal(findQuote(text, 'second'), null);
  assert.equal(findQuote(text, '= + −'), null);
});

test('a real page: text, formulas and fractions inside lines', async () => {
  const { getDocument, OPS } = globalThis.pdfjsLib;
  const data = new Uint8Array(fs.readFileSync(new URL('../../samples/calculus-made-easy.pdf', import.meta.url)));
  const pdf = await getDocument({ data, verbosity: 0, fontExtraProperties: true }).promise;
  const pages = await Promise.all([38, 39, 40, 41, 42].map(async (number) => readPage(await pdf.getPage(number), OPS)));
  const near = [-2, -1, 1, 2].map((distance) => ({ page: pages[2 + distance], distance }));
  const blocks = pageBlocks(pages[2], { near, body: bodySize(pages) });
  const texts = blocks.filter((block) => block.runs).map(textOf);
  assert.ok(texts[0].startsWith('algebraical expressions, and enable you'), 'the title and the number of the page are gone');
  assert.ok(texts.includes('* is an added constant and vanishes (see p. 25).'), texts.join('\n')); // * = the fraction 3/5
  assert.ok(blocks.some((block) => block.type === 'cut'), 'big formulas are pictures');
  await pdf.loadingTask.destroy();
});
