// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { softly, titleSize } from '../src/utils/coverTitle.js';

const parts = (text) => softly(text).split('\u00ad');

test('a long word may be divided between its syllables, a short one stays', () => {
  assert.equal(softly('Преступление и наказание'), 'Преступление и наказание');
  assert.ok(parts('Достопримечательность').length > 3);
  assert.equal(parts('Достопримечательность').join(''), 'Достопримечательность');
  for (const word of ['Достопримечательность', 'Высокопревосходительство', 'Электроэнергетика:', 'Internationalization']) {
    const pieces = parts(word);
    assert.ok(pieces.every((one) => /[aeiouyаеёиоуыэюя]/i.test(one)), pieces.join('-'));
    assert.ok(pieces[0].length >= 2 && pieces.at(-1).length >= 3, pieces.join('-'));
    assert.ok(!pieces.some((one) => /^[ьъй]/i.test(one)), pieces.join('-'));
  }
});

test('a title takes as much place as the cover has', () => {
  assert.equal(titleSize('Дюна'), titleSize('1984'));
  const sizes = ['Дюна', 'Преступление и наказание', 'Структура и интерпретация компьютерных программ', 'Нормативные документы, справочные материалы и рекомендации для студентов и преподавателей вечерних отделений'].map(titleSize);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  assert.ok(sizes[0] <= 13 && sizes.at(-1) >= 7 && sizes[0] > sizes.at(-1));
  assert.ok('Преступление'.length * 0.6 * titleSize('Преступление и наказание') <= 74, 'the longest word is whole');
  assert.ok(titleSize('') > 0);
});
