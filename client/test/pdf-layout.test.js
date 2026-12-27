// SPDX-License-Identifier: AGPL-3.0-or-later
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
