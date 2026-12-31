// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareTitles } from '../src/utils/titles.js';

const check = (sorted) => assert.deepEqual([...sorted].reverse().sort(compareTitles), sorted);

test('Kazakh titles stand in the order of the alphabet', () => {
  check(['Абай жолы', 'Әке', 'Бала', 'Гүл', 'Ғасыр', 'Дала', 'Көксерек', 'Қан мен тер', 'Лашын', 'Нұр', 'Ңа', 'Орман', 'Өмір', 'Пар',
    'Уақыт', 'Ұшқан ұя', 'Үміт', 'Фараби', 'Хан', 'Һәм', 'Цирк', 'Ыстық', 'Ілияс', 'Эпос']);
});

test('numbers, big letters, ё and Latin titles', () => {
  check(['Том 2', 'Том 10']);
  check(['алиса', 'Белый клык']);
  check(['Ежи', 'Ёлка', 'Ель', 'Жизнь']);
  check(['Alice', 'Émile', 'Zorba', 'Абай жолы']);
});
