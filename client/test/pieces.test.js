// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileInPieces } from '../src/utils/pieces.js';

const BLOCK = 256 * 1024;
const data = Uint8Array.from({ length: 5 * BLOCK + 100 }, (_, i) => (i * 31) % 251);

function open(options) {
  const asked = [];
  const readPiece = async (from, to) => {
    asked.push(from / BLOCK);
    return data.slice(from, to).buffer;
  };
  return { asked, ...fileInPieces({ name: 'a.pdf', size: data.length, readPiece, ...options }) };
}
const bytes = async (file, from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());

test('gives the same bytes as the file', async () => {
  const { file } = open();
  for (const [from, to] of [[0, 10], [BLOCK - 5, BLOCK + 5], [100, 3 * BLOCK + 1], [5 * BLOCK, data.length], [0, undefined]]) {
    assert.deepEqual(await bytes(file, from, to), data.slice(from, to));
  }
});

test('reads a block once and forgets the oldest when there are too many', async () => {
  const { file, asked } = open({ keep: 2 });
  for (const number of [0, 1, 0, 2, 0, 1]) await bytes(file, number * BLOCK, number * BLOCK + 10);
  assert.deepEqual(asked, [0, 1, 2, 1]);
});

test('more blocks at once than it keeps', async () => {
  const { file } = open({ keep: 2 });
  assert.deepEqual(await bytes(file, 0, data.length), data);
});

test('a block that failed is read again', async () => {
  let calls = 0;
  const readPiece = async (from, to) => {
    if (++calls === 1) throw new Error('no connection');
    return data.slice(from, to).buffer;
  };
  const { file } = fileInPieces({ name: 'a.pdf', size: data.length, readPiece });
  await assert.rejects(bytes(file, 0, 10));
  assert.deepEqual(await bytes(file, 0, 10), data.slice(0, 10));
});
