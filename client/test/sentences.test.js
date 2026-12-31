// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { cutSentences, languageOf } from '../src/reader/sentences.js';

const read = (lang, ...texts) => cutSentences(texts.map((text) => (text === '\n' ? { text: ' ' } : { text, node: text })), lang);

test('a sentence goes through several pieces of text and knows its places', () => {
  const [first, second, ...rest] = read('en', 'She said: ', 'hello', ' there. Then', '\n', 'she left.');
  assert.deepEqual(rest, []);
  assert.deepEqual(first, { text: 'She said: hello there.', start: ['She said: ', 0], end: [' there. Then', 7] });
  assert.deepEqual(second, { text: 'Then she left.', start: [' there. Then', 8], end: ['she left.', 9] });
});

test('short words with a dot do not end a sentence, signs without letters are not read', () => {
  assert.deepEqual(read('en', 'Mr. Smith met J. Verne. They talked.').map((one) => one.text), ['Mr. Smith met J. Verne.', 'They talked.']);
  assert.deepEqual(read('ru', 'В 1990 г. Анна уехала. Потом вернулась!').map((one) => one.text), ['В 1990 г. Анна уехала.', 'Потом вернулась!']);
  assert.deepEqual(read('en', ' * * * '), []);
});

test('hidden hyphens are not spoken, but the places count them', () => {
  const [one] = read('en', ' won\u00ADder\u00ADful\nday. ');
  assert.deepEqual([one.text, one.start[1], one.end[1]], ['wonderful day.', 1, 17]);
});

test('a page without dots is read in parts', () => {
  const parts = read('en', 'word '.repeat(300));
  assert.equal(parts.length, 3);
  assert.equal(parts.map((one) => one.text).join(' ').split(' ').length, 300);
  assert.equal(read('en', 'x'.repeat(1200)).map((one) => one.text).join('').length, 1200);
});

test('a broken language of the book does not stop the reading', () => {
  assert.equal(read('not a language', 'One. Two.').length, 2);
});

test('the voice speaks the language of the letters', () => {
  assert.equal(languageOf('Привет, мир', 'en'), 'ru');
  assert.equal(languageOf('Қазақ тілі', ''), 'kk');
  assert.equal(languageOf('Сәлем', 'kk-KZ'), 'kk');
  assert.equal(languageOf('Добрий день', 'uk'), 'uk');
  assert.equal(languageOf('Bonjour', 'fr-FR'), 'fr');
  assert.equal(languageOf('Hello', 'ru'), 'en');
  assert.equal(languageOf('Hello', undefined), 'en');
  assert.equal(languageOf('こんにちは', 'ja'), 'ja');
  assert.equal(languageOf('1984', 'ru'), 'ru');
});
