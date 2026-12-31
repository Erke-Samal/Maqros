// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { addWords, isScan, lineBox, textOf } from '../public/ocr.js';
import { wordItems } from '../public/pdf-text.js';

const line = (y, height, ...words) => words.map((word, i) => [1000 + i * 1500, y, 1400, height, word]);

test('words of a scan become text, a divided word is whole again', () => {
  const lines = [line(1000, 100, 'Одна', 'кни-'), line(1200, 100, 'га', 'и', 'Санкт-'), line(1400, 100, 'Петербург')];
  assert.equal(textOf(lines), 'Одна книга и Санкт- Петербург');
});

test('a big first letter does not make the whole line big', () => {
  assert.deepEqual(lineBox([[0, 900, 300, 400, 'A'], [400, 1000, 500, 100, 'person'], [1000, 1000, 500, 110, 'reads']]), { x0: 0, x1: 1500, top: 1000, bottom: 1110 });
});

test('a crooked page has the same size of letters, a title is bigger', () => {
  const crooked = Array.from({ length: 6 }, (_, i) => [[1000, 2000 + i * 200, 900, 93, 'қайда'], [2000, 1960 + i * 200, 900, 50, 'сома'], [3000, 1920 + i * 200, 900, 72, 'бота']]);
  const title = [[1000, 1000, 4000, 144, 'Бала']];
  const items = wordItems([title, ...crooked], { width: 600, height: 1000 });
  assert.ok(items[0].size > 19 && items[0].size < 21);
  assert.ok(items.slice(1).every(({ size }) => Math.abs(size - 10) < 0.2));
  assert.deepEqual(items.slice(1, 4).map(({ text }) => text), ['қайда', ' ', 'сома']);
});

test('a book with some recognized pages', async () => {
  const own = ['', 'x'.repeat(50), '7'];
  const book = { sections: own, getPageText: async (index) => own[index] };
  addWords(book, [{ page: 0, lang: 'kaz', lines: [line(1000, 100, 'сөз')] }, { page: 2, lang: '', lines: [] }]);
  assert.equal(await book.getPageText(0), 'сөз');
  assert.equal(await book.getPageText(2), '7');
  assert.equal(book.wordsLang(), 'kk');
  assert.equal(await isScan(book), false);
  own[1] = '';
  assert.equal(await isScan(book), true);
});
