// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { isRtf, rtfToHtml } from '../public/rtf.js';

const read = (text) => rtfToHtml(new TextEncoder().encode(text));
const HEAD = String.raw`{\rtf1\ansi\ansicpg1251{\fonttbl{\f0\fcharset204 Times;}{\f1\fcharset0 Arial;}}{\stylesheet{\s1 heading 1;}}`;

test('rtf: letters of a code page and of unicode', () => {
  assert.equal(read(String.raw`${HEAD}\f0 \'cf\'f0\'e8\u1074?\'e5\'f2\par}`).html, '<p>Привет</p>');
  assert.equal(read(String.raw`${HEAD}{\uc2\u1179??}\u1201?\par}`).html, '<p>құ</p>');
  assert.equal(read(String.raw`${HEAD}a\~b\emdash c \{d\}\par}`).html, '<p>a\u00A0b—c {d}</p>');
});

test('rtf: paragraphs, titles, bold words, tables', () => {
  const { html } = read(String.raw`${HEAD}\pard\s1 One\par\pard A {\b bold} word\par\trowd\intbl a\cell b\cell\row\pard End}`);
  assert.equal(html, '<h1>One</h1>\n<p>A <b>bold</b> word</p>\n<table><tr><td>a</td><td>b</td></tr></table>\n<p>End</p>');
});

test('rtf: a link, a note, a picture', () => {
  const { html } = read(String.raw`${HEAD}{\field{\*\fldinst HYPERLINK "https://a.b"}{\fldrslt site}} x{\footnote\pard Note\par}{\*\shppict{\pict\pngblip 89504e47}}{\nonshppict{\pict\wmetafile8 00}}\par}`);
  assert.match(html, /<a href="https:\/\/a\.b">site<\/a>/);
  assert.match(html, /href="#note-1">\[1\]<\/a><\/sup>/);
  assert.match(html, /<li id="note-1"><p>Note<\/p>/);
  assert.deepEqual(html.match(/<img[^>]*>/g), ['<img src="data:image/png;base64,iVBORw==">']);
});

test('rtf: a note and a list the way LibreOffice writes them', () => {
  const { html } = read(String.raw`${HEAD}{\listtext\pard\plain \u-3913\'3f\tab}one\par word{{\super \chftn{\*\footnote \chftn\pard\plain Here.}}} end\par}`);
  assert.match(html, /^<p>•\tone<\/p>\n<p>word<sup>.*<\/sup> end<\/p>/);
  assert.match(html, /<li id="note-1"><p>Here\.<\/p>/);
});

test('rtf: the title, hidden parts, no tags from the text', () => {
  const book = read(String.raw`${HEAD}{\info{\title My book}{\author Me}}{\header secret}{\*\unknown secret}{\v secret}<script>x</script>\par}`);
  assert.deepEqual([book.title, book.author], ['My book', 'Me']);
  assert.ok(!/secret|<script/.test(book.html), book.html);
});

test('rtf: a cut or strange file does not break it', () => {
  assert.equal(read(String.raw`${HEAD}\pard Words {\b and`).html, '<p>Words <b>and</b></p>');
  assert.equal(read('}}}{\\rtf1 a}}}b').html, '<p>ab</p>');
  assert.ok(isRtf(new TextEncoder().encode('{\\rtf1')) && !isRtf(new TextEncoder().encode('{\\rt')));
});
