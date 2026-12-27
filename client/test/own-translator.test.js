// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { pickLanguage } from '../src/reader/ownTranslator.js';

test('only a downloaded language of this direction translates', () => {
  const languages = [{ id: 'en-ru', from: 'en', to: 'ru', has: true }, { id: 'ru-en', from: 'ru', to: 'en', has: false }];
  assert.equal(pickLanguage(languages, 'en', 'ru').id, 'en-ru');
  assert.equal(pickLanguage(languages, 'ru', 'en'), null); // not downloaded
  assert.equal(pickLanguage(languages, 'kk', 'ru'), null);
  assert.equal(pickLanguage(languages, 'en', 'en'), null);
});
