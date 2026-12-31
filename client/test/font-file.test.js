// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { missingLetters, readFont } from '../src/utils/fontFile.js';

const u16 = (...list) => list.flatMap((n) => [(n >> 8) & 255, n & 255]);
const u32 = (n) => u16(n >>> 16, n & 65535);
const letters = (text) => [...text].flatMap((letter) => u16(letter.charCodeAt(0)));

// a font without letters, only the tables that are read
function font({ names, weight = 400, italic = false, range, cmap }) {
  const texts = names.map(([, , text]) => letters(text));
  let offset = 0;
  const records = names.flatMap(([id, language], i) => {
    const record = u16(3, 1, language, id, texts[i].length, offset);
    offset += texts[i].length;
    return record;
  });
  const tables = {
    name: [...u16(0, names.length, 6 + records.length), ...records, ...texts.flat()],
    'OS/2': [...u16(4, 0, weight), ...Array(56).fill(0), ...u16(italic ? 1 : 0)],
  };
  if (range) tables.fvar = [...u16(1, 0, 16, 2, 1, 20), ...u16(0, 0), ...u32(0x77676874), ...u16(range[0], 0, 400, 0, range[1], 0), ...u16(0, 256)];
  if (cmap) tables.cmap = cmap;
  let at = 12 + Object.keys(tables).length * 16;
  const list = Object.entries(tables).flatMap(([tag, bytes]) => {
    const entry = [...[...tag].map((letter) => letter.charCodeAt(0)), ...u32(0), ...u32(at), ...u32(bytes.length)];
    at += bytes.length;
    return entry;
  });
  return new Uint8Array([...u32(0x00010000), ...u16(Object.keys(tables).length, 0, 0, 0), ...list, ...Object.values(tables).flat()]).buffer;
}

test('name, weight and italic of a font', () => {
  assert.deepEqual(readFont(font({ names: [[1, 0x409, 'Literata']] })), { family: 'Literata', weight: '400', italic: false });
  assert.deepEqual(readFont(font({ names: [[1, 0x409, 'Literata']], weight: 700, italic: true })), { family: 'Literata', weight: '700', italic: true });
});

test('all files of a family get one name, the english one if there is', () => {
  const names = [[1, 0x409, 'Literata Light'], [16, 0x419, 'Литерата'], [16, 0x409, 'Literata']];
  assert.equal(readFont(font({ names, weight: 300 })).family, 'Literata');
  assert.equal(readFont(font({ names: names.slice(0, 2) })).family, 'Литерата');
});

test('a variable font has a range of weights', () => {
  assert.equal(readFont(font({ names: [[1, 0x409, 'Inter']], range: [100, 900] })).weight, '100 900');
});

test('Kazakh letters that a font does not have', () => {
  const file = fs.readFileSync(new URL('../public/foliate-js/vendor/pdfjs/standard_fonts/LiberationSans-Regular.ttf', import.meta.url));
  const real = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  assert.equal(missingLetters(real), 'әғқңөұүһ'); // the same answer as fontTools gives
  const list = (...groups) => [...u16(0, 1, 3, 10), ...u32(12), ...u16(12, 0), ...u32(0), ...u32(0), ...u32(groups.length),
    ...groups.flatMap(([from, to]) => [...u32(from), ...u32(to), ...u32(1)])];
  const own = (cmap) => missingLetters(font({ names: [], cmap }));
  assert.equal(own(list([0x20, 0x7e], [0x410, 0x44f], [0x456, 0x456])), 'әғқңөұүһ'); // Russian and Ukrainian
  assert.equal(own(list([0x20, 0x4ff])), '');
  assert.equal(own(list([0x20, 0x7e])), ''); // no Cyrillic at all
  // the older table: from 0x410 to 0x44f, and the last segment that every font has
  const old = u16(0, 1, 3, 1, 0, 12, 4, 32, 0, 4, 0, 0, 0, 0x44f, 0xffff, 0, 0x410, 0xffff, 1, 1, 0, 0);
  assert.equal(own(old), 'әғқңөұүһі');
  assert.equal(missingLetters(new ArrayBuffer(3)), '');
});

test('other files are refused', () => {
  const bad = { message: 'this is not a TTF or OTF font' };
  assert.throws(() => readFont(new TextEncoder().encode('hello, this is only a text').buffer), bad);
  assert.throws(() => readFont(new ArrayBuffer(0)), bad);
  assert.throws(() => readFont(font({ names: [] })), bad);
  assert.throws(() => readFont(font({ names: [[1, 0x409, 'Cut']] }).slice(0, 30)), bad);
});
