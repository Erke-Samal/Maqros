// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { cutText } from '../src/reader/cutText.js';
import { findWay, isReady } from '../src/reader/ownTranslator.js';

const pair = (from, to, has = true) => ({ id: `${from}-${to}`, from, to, has });
const languages = [pair('en', 'ru'), pair('ru', 'en', false), pair('de', 'en'), pair('en', 'de', false)];
const ids = (way) => way?.map(({ id }) => id);

test('two foreign languages go through English', () => {
  assert.deepEqual(ids(findWay(languages, 'en', 'ru')), ['en-ru']);
  assert.deepEqual(ids(findWay(languages, 'de', 'ru')), ['de-en', 'en-ru']);
  assert.equal(findWay(languages, 'kk', 'ru'), null);
  assert.equal(findWay(languages, 'en', 'en'), null);
  assert.equal(findWay(languages, '', 'ru'), null);
});

test('a way is ready when all its models are downloaded', () => {
  assert.equal(isReady(findWay(languages, 'de', 'ru')), true);
  assert.equal(isReady(findWay(languages, 'ru', 'de')), false);
  assert.equal(isReady(null), false);
});

test('a long text is cut at the ends of sentences and nothing is lost', () => {
  const text = `${'One two three. '.repeat(20)}End.\nThe second line.`;
  const lines = cutText(text, 50);
  assert.equal(lines.length, 2);
  for (const part of lines.flat()) assert.ok(part.length <= 50, part);
  const words = (some) => some.split(/\s+/).filter(Boolean).join(' ');
  assert.equal(words(lines.map((line) => line.join(' ')).join(' ')), words(text));
  const oneWord = cutText('a'.repeat(120), 50);
  assert.equal(oneWord.flat().join('').length, 120);
});
