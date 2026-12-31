// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadTexts, message, setTexts, t } from '../src/i18n/index.js';
import kk from '../src/i18n/kk.js';
import ru from '../src/i18n/ru.js';

await loadTexts('ru');
await loadTexts('kk');

const src = path.join(import.meta.dirname, '../src');
const holes = (text) => [...new Set(text.match(/\{\w+\}/g))].sort();
const forms = (text) => (typeof text === 'object' ? Object.values(text) : [text]);

function usedTexts() {
  const files = fs.readdirSync(src, { recursive: true }).filter((file) => /\.jsx?$/.test(file) && !file.startsWith('i18n'));
  const code = files.map((file) => fs.readFileSync(path.join(src, file), 'utf8')).join('\n');
  const direct = [...code.matchAll(/(?<![\w.])t\((?:'([^'\n]+)'|"([^"\n]+)")/g)].map(([, one, two]) => one ?? two);
  // names in lists: label: 'Sepia', <Choice label="Font" options={[['left', 'Left']]} />
  const named = [...code.matchAll(/\blabel(?:: '([^'\n]+)'|="([^"\n]+)")/g)].map(([, one, two]) => one ?? two);
  const options = [...code.matchAll(/<(?:Choice|LayoutCards)\s[\s\S]*?options=\{(\[.*\])\}/g)].flatMap(([, list]) => [...list.matchAll(/\[(?:'\w+'|\d+), '([^']+)'\]/g)].map(([, text]) => text));
  return new Set([...direct, ...named, ...options]);
}

test('every text of the pages has a translation', () => {
  const used = [...usedTexts()];
  assert.ok(used.length > 200);
  for (const [name, texts] of Object.entries({ ru, kk })) {
    assert.deepEqual(used.filter((text) => !texts[text]), [], name);
  }
});

test('both languages have the same texts with the same places for values', () => {
  assert.deepEqual(Object.keys(kk).sort(), Object.keys(ru).sort());
  for (const texts of [ru, kk]) {
    for (const [key, value] of Object.entries(texts)) {
      for (const form of forms(value)) {
        assert.ok(holes(form).every((hole) => holes(key).includes(hole)), key);
        if (!key.includes('{what}…') && !key.startsWith('Could not load')) assert.deepEqual(holes(form), holes(key), key);
      }
    }
  }
});

test('numbers choose the right form', () => {
  setTexts('ru');
  assert.deepEqual([1, 3, 5, 21].map((count) => t('{count} words', { count })), ['1 слово', '3 слова', '5 слов', '21 слово']);
  setTexts('kk');
  assert.equal(t('{count} words', { count: 5 }), '5 сөз');
  setTexts('en');
  assert.deepEqual([1, 5].map((count) => t('{count} words', { count })), ['1 word', '5 words']);
  assert.equal(t('Edit {title}', { title: '$& {count}' }), 'Edit $& {count}');
});

test('messages of the core are translated, unknown ones stay as they are', () => {
  setTexts('ru');
  assert.equal(message('book not found'), 'книга не найдена');
  assert.equal(message('the folder with the books is not there: /mnt/a {b}'), 'папки с книгами нет на месте: /mnt/a {b}');
  assert.equal(message('database: disk is full'), 'database: disk is full');
  setTexts('en');
});
