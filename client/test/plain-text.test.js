// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, frontMatter, gutenbergInfo, paragraphs, textToHtml, titleLevel } from '../public/plain-text.js';

const RUSSIAN = 'Глава первая. Все счастливые семьи похожи друг на друга, каждая несчастливая семья несчастлива по-своему.';

// the bytes of a text in an old encoding, made from the table of the decoder itself
function encode(text, name) {
  const table = new Map(Array.from({ length: 256 }, (_, byte) => [new TextDecoder(name).decode(Uint8Array.of(byte)), byte]));
  return Uint8Array.from(text, (letter) => table.get(letter));
}

test('finds the encoding', () => {
  for (const name of ['windows-1251', 'koi8-r', 'ibm866']) assert.equal(decode(encode(RUSSIAN, name)), RUSSIAN, name);
  const french = 'Le caf\u00e9 \u00e9tait d\u00e9j\u00e0 ferm\u00e9 \u00e0 cette heure.';
  assert.equal(decode(encode(french, 'windows-1252')), french);
  const kazakh = 'Әуезов «Абай жолы» 😀';
  assert.equal(decode(new TextEncoder().encode(kazakh)), kazakh);
  assert.equal(decode(new TextEncoder().encode(kazakh.repeat(50)).slice(0, -1)).slice(0, 10), kazakh.slice(0, 10)); // cut in a letter
  assert.equal(decode(new Uint8Array(Buffer.from(`\uFEFF${kazakh}`, 'utf16le'))), kazakh);
  assert.equal(decode(encode('Ж', 'koi8-r'), 'koi8-r'), 'Ж'); // the file names it itself
  assert.equal(decode(encode(RUSSIAN, 'windows-1251'), 'no-such-thing'), RUSSIAN);
});

test('knows titles of chapters', () => {
  for (const line of ['CHAPTER I. Down the Rabbit-Hole', 'Chapter 12', 'Глава пятая', 'ГЛАВА 5', 'Глава I. Утро', '5-бөлім', 'Бірінші тарау', 'XIV.', 'Epilogue', 'Пролог', 'Chapter\nOne']) {
    assert.equal(titleLevel(line), 2, line);
  }
  for (const line of ['PART ONE', 'Часть вторая', 'Книга 3', 'Том I']) assert.equal(titleLevel(line), 1, line);
  for (const line of ['', 'Chapter 5 was the longest one.', 'Часть людей ушла.', 'Part of her was glad.', 'Книга лежала на столе.', 'Mix it well.', 'Он сел.', '1984', 'Chapter 1, page 7,']) {
    assert.equal(titleLevel(line), 0, line);
  }
});

test('lines that were cut become paragraphs again', () => {
  const text = `CHAPTER I

It was a bright cold day in April, and the clocks were striking
thirteen. He went quickly through the glass doors, though not well-
known, and up.

    Twinkle, twinkle,
      little star,
    How I wonder

The end of the page was here, and nothing else happened that day.`;
  assert.deepEqual(paragraphs(text), [
    { level: 2, text: 'CHAPTER I' },
    { level: 0, text: 'It was a bright cold day in April, and the clocks were striking thirteen. He went quickly through the glass doors, though not well-known, and up.' },
    { level: 0, text: 'Twinkle, twinkle,\nlittle star,\nHow I wonder' },
    { level: 0, text: 'The end of the page was here, and nothing else happened that day.' },
  ]);
});

test('paragraphs that begin with an indent, and one line for a paragraph', () => {
  const indented = '    Он вышел из дома рано утром, когда все ещё\nспали, и пошёл по дороге к реке, где\nстояла лодка его отца, старая и чёрная.\n    Лодка была полна воды, и он долго стоял\nна берегу.';
  assert.deepEqual(paragraphs(indented).map((one) => one.text.slice(0, 5)), ['Он вы', 'Лодка']);
  const long = 'Слово за словом. '.repeat(20).trim();
  assert.deepEqual(paragraphs(`Глава 1\n${long}\n${long}`).map((one) => one.level), [2, 0, 0]);
});

test('a very long paragraph is one, a file of short lines is many', () => {
  const words = 'The quick brown fox jumps over the lazy dog and runs away into the dark forest. '.repeat(70).trim();
  assert.deepEqual(paragraphs(words.replace(/(.{50,68}) /g, '$1\n')), [{ level: 0, text: words }]);
  const talk = Array.from({ length: 80 }, (_, i) => (i % 9 ? '- Yes, he said.' : '- And then we went to the river to look for the old boat.'));
  assert.equal(paragraphs(talk.join('\n')).length, 80);
});

test('the contents are not chapters', () => {
  const list = Array.from({ length: 6 }, (_, i) => `Глава ${i + 1}`);
  const long = 'Слово за словом. '.repeat(20).trim();
  assert.deepEqual(paragraphs([...list, 'Глава 1', long].join('\n')).map((one) => one.level), [0, 0, 0, 0, 0, 0, 2, 0]);
});

test('html signs in a text stay signs', () => {
  assert.equal(textToHtml('a < b & <script>'), '<p>a &lt; b &amp; &lt;script&gt;</p>');
});

test('title and author from the file', () => {
  assert.deepEqual(gutenbergInfo('The Project Gutenberg eBook of X\r\n\r\nTitle: Alice\r\n        in Wonderland\r\n\r\nAuthor: Lewis Carroll\r\n'), { title: 'Alice in Wonderland', author: 'Lewis Carroll' });
  assert.deepEqual(gutenbergInfo('Title: a list'), {});
  assert.deepEqual(frontMatter('---\ntitle: "My: book"\nauthor: Me\n---\n# One'), { title: 'My: book', author: 'Me', text: '# One' });
  assert.deepEqual(frontMatter('---\nA line\n---\nmore'), { text: '---\nA line\n---\nmore' });
});
