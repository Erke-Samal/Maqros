// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { encodingOf, openChm, readSystem, resolveInside } from '../public/chm.js';
import { unpackLzx } from '../public/lzx.js';
import { isPalm, readPalm } from '../public/palm.js';

const file = (name) => path.join(import.meta.dirname, '../../desktop/tests/files', name);
const cyrillic = (bytes) => new TextDecoder('windows-1251').decode(bytes);

test('files inside a chm', async () => {
  const chm = await openChm(await fs.openAsBlob(file('book.chm')));
  const system = readSystem(await chm.read('/#SYSTEM'));
  assert.deepEqual([cyrillic(system.title), cyrillic(system.contents), encodingOf(system.language)], ['Бумажная лодка', 'book.hhc', 'windows-1251']);
  for (const name of ['/pages/one.htm', '/PAGES/Two.htm']) {
    const page = cyrillic(await chm.read(name)); // longer than one piece
    assert.match(page, /^<html>[\s\S]*<\/html>\s*$/);
    for (const i of [1, 450, 899]) assert.ok(page.includes(`Абзац ${i}. `), `${name} ${i}`);
  }
  assert.deepEqual([...(await chm.read('/pages/boat.png')).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(await chm.read('/no.htm'), null);
});

test('a broken chm gives an error and never hangs', async () => {
  const bytes = fs.readFileSync(file('book.chm'));
  await assert.rejects(openChm(new Blob([bytes.subarray(0, 300)])));
  let failed = 0;
  for (let i = 0; i < 300; i++) {
    const copy = Uint8Array.from(bytes);
    for (let n = 0; n < 5; n++) copy[(i * 7919 + n * 104729) % copy.length] ^= 1 + (i % 255);
    try {
      const chm = await openChm(new Blob([copy]));
      for (const name of chm.files.keys()) if (name.endsWith('.htm')) await chm.read(name);
    } catch {
      failed += 1;
    }
  }
  assert.ok(failed > 50, `${failed}`);
  assert.throws(() => unpackLzx(new Uint8Array(100), 16, 1000));
});

test('links between the pages of a chm', () => {
  assert.deepEqual(resolveInside('../start.htm#a', '/pages/one.htm'), ['/start.htm', 'a']);
  assert.deepEqual(resolveInside('pages\\two%20b.htm', '/start.htm'), ['/pages/two b.htm', '']);
  assert.deepEqual(resolveInside('ms-its:book.chm::/pages/one.htm'), ['/pages/one.htm', '']);
  assert.deepEqual(resolveInside('#note', '/pages/one.htm'), ['/pages/one.htm', 'note']);
  assert.deepEqual(resolveInside('../../../x.htm', '/a/b.htm'), ['/x.htm', '']);
  for (const outside of ['https://example.org/', 'javascript:alert(1)', '//example.org/a.htm', 'file:///etc/passwd']) assert.equal(resolveInside(outside), null);
});

test('a book of Palm', () => {
  const bytes = new Uint8Array(fs.readFileSync(file('boat.pdb')));
  assert.ok(isPalm(bytes));
  const { name, text } = readPalm(bytes);
  assert.equal(cyrillic(name), 'The_paper_boat');
  const words = cyrillic(text);
  assert.equal(words.length, 19808);
  assert.ok(words.startsWith('Глава 1\n') && words.includes('Глава 2\n') && words.endsWith('the same water 79.'));
  assert.throws(() => readPalm(bytes.subarray(0, 90)));
});
