// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { pickVoice } from '../src/reader/voices.js';

test('a downloaded voice reads its language, the choice of the reader comes first', () => {
  const voices = [
    { id: 'raya', lang: 'kk', has: false },
    { id: 'iseke', lang: 'kk', has: true },
    { id: 'denis', lang: 'ru', has: true },
    { id: 'dmitri', lang: 'ru', has: true },
  ];
  assert.equal(pickVoice(voices, 'kk', {}), 'iseke');
  assert.equal(pickVoice(voices, 'kk', { kk: 'raya' }), 'iseke'); // it was deleted
  assert.equal(pickVoice(voices, 'ru', { ru: 'dmitri' }), 'dmitri');
  assert.equal(pickVoice(voices, 'ru', { ru: 'system' }), null);
  assert.equal(pickVoice(voices, 'en', {}), null);
});
