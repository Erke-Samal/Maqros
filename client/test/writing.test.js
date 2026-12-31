// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { epubFiles, fileName, languageOf, makeWebPage } from '../src/writing/book.js';
import { firstDoc, KINDS } from '../src/writing/kinds.js';
import { countWords, headingsOf, readDoc, startOf } from '../src/writing/schema.js';
import { crc32, zip } from '../src/writing/zip.js';

const say = (text, ...marks) => ({ type: 'text', text, ...(marks.length && { marks }) });
const p = (...content) => ({ type: 'paragraph', content });
const h = (text, level = 1, more = {}) => ({ type: 'heading', attrs: { level, ...more }, content: [say(text)] });
const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
const make = (...content) => readDoc(JSON.stringify({ type: 'doc', content }));
const math = (tex) => `<math><mi>${tex}</mi></math>`;
const DRAFT = { id: '0b9f6d0e-5c4f-4b0e-9d3c-1f2a3b4c5d6e', kind: 'story', title: 'Fish & <chips>', author: 'Me', day: '2026-12-31' };
const files = (draft, doc) => Object.fromEntries(epubFiles({ ...DRAFT, ...draft }, doc, math));

test('chapters of a story are pages of their own, the sections are in the contents', () => {
  const doc = make(h('One'), p(say('a < b & c', { type: 'strong' }, { type: 'em' })), h('Inside', 2), p(say('x')), h('Two'), p());
  const book = files({}, doc);
  assert.deepEqual(Object.keys(book).slice(0, 7), ['mimetype', 'META-INF/container.xml', 'book/content.opf', 'book/nav.xhtml', 'book/style.css', 'book/title.xhtml', 'book/text-1.xhtml']);
  assert.match(book['book/text-1.xhtml'], /<strong><em>a &lt; b &amp; c<\/em><\/strong>/);
  assert.match(book['book/nav.xhtml'], /<ol><li><a href="text-1.xhtml#head-1">One<\/a><ol><li><a href="text-1.xhtml#head-2">Inside<\/a><\/li><\/ol><\/li><li><a href="text-2.xhtml#head-3">Two<\/a><\/li><\/ol>/);
  assert.match(book['book/content.opf'], /<dc:title>Fish &amp; &lt;chips&gt;<\/dc:title>/);
});

test('a scientific text has numbers, notes and formulas', () => {
  const doc = make(h('Abstract', 1, { plain: true }), h('Start'), p(say('see'), { type: 'footnote', attrs: { text: 'a "note"' } }), h('More', 2), h('End'), h('Last', 2), { type: 'formula', attrs: { tex: 'x' } });
  const text = files({ kind: 'science' }, doc)['book/text-1.xhtml'];
  assert.deepEqual([...text.matchAll(/<h[12] id[^>]*>([^<]*)/g)].map(([, title]) => title), ['Abstract', '1\u2002Start', '1.1\u2002More', '2\u2002End', '2.1\u2002Last']);
  assert.match(text, /href="#note-1" epub:type="noteref"/);
  assert.match(text, /<aside id="note-1"[^>]*>.*a &quot;note&quot;/);
  assert.match(text, /<div data-tex="x"><math>/);
});

test('a picture is a file once, however often it is shown', () => {
  const book = files({}, make({ type: 'picture', attrs: { src: PICTURE, caption: 'A' } }, { type: 'picture', attrs: { src: PICTURE } }));
  assert.equal(book['book/pictures/1.png'].length, 8);
  assert.equal(Object.keys(book).filter((name) => /pictures/.test(name)).length, 1);
  assert.match(makeWebPage(DRAFT, make({ type: 'picture', attrs: { src: PICTURE } }), math), /<img src="data:image\/png/);
});

test('a text from another device can not bring in code', () => {
  const link = (href) => p(say('x', { type: 'link', attrs: { href } }));
  assert.ok(make(link('https://example.org/a')));
  for (const wrong of [link('javascript:alert(1)'), { type: 'picture', attrs: { src: 'https://example.org/spy.png' } }, { type: 'picture', attrs: { src: 'data:image/svg+xml;base64,AAAA' } }, { type: 'script' }, h('x', 9), { type: 'paragraph', attrs: { align: 'left; background: url(x)' } }]) {
    assert.throws(() => make(wrong));
  }
});

test('every kind begins with a good text', () => {
  for (const { id } of KINDS) assert.equal(startOf(readDoc(firstDoc(id))), '');
  assert.equal(headingsOf(readDoc(firstDoc('science'))).length, 4);
});

test('words, the first line and the language', () => {
  const doc = make(h('Title'), p(say("Don't stop, well-known 3 reasons")), p(say('ещё')));
  assert.equal(countWords(doc), 7);
  assert.equal(startOf(doc), "Don't stop, well-known 3 reasons ещё");
  assert.deepEqual(['The night', 'Тёмная ночь', 'Қараңғы түн'].map(languageOf), ['en', 'ru', 'kk']);
  assert.equal(fileName(' a/b: "c"? '), 'a b c');
});

test('the zip is a real one', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const bytes = Buffer.concat(zip([['mimetype', 'application/epub+zip'], ['ж.txt', 'x']]));
  assert.equal(bytes.subarray(30, 58).toString(), 'mimetypeapplication/epub+zip');
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  assert.equal(bytes.readUInt32LE(bytes.readUInt32LE(bytes.length - 6)), 0x02014b50);
});

test('a book with formulas brings their font', () => {
  const font = new Uint8Array([1, 2, 3]);
  const names = (...content) => epubFiles(DRAFT, make(...content), math, font).map(([name]) => name);
  assert.ok(names({ type: 'formula', attrs: { tex: 'x' } }).includes('book/math.woff2'));
  assert.ok(!names({ type: 'paragraph' }).includes('book/math.woff2'));
});
