// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeZip } from '../../desktop/tests/bombs.mjs';
import { MAX_FILE, MAX_FILES, MAX_TEXT, openZip, TOO_BIG } from '../public/unpack-limits.js';

globalThis.window = {};
const { startWorker } = await import('../public/worker-files.js');
const MB = 1024 * 1024;
const zip = (files) => new Blob([makeZip(files)]);
const zeros = Buffer.alloc(3 * MB);

test('a normal zip', async () => {
  const { entries, text, blob } = await openZip(zip([{ name: 'a.txt', data: Buffer.from('hello') }, { name: 'b.bin', data: zeros }]));
  assert.deepEqual(entries.map((one) => one.filename), ['a.txt', 'b.bin']);
  assert.equal(await text(entries[0]), 'hello');
  assert.equal((await blob(entries[1])).size, 3 * MB);
});

test('a zip that is too big inside', async () => {
  const says = (size, count = 1) => zip(Array.from({ length: count }, (_, i) => ({ name: `${i}`, data: zeros, size })));
  await assert.rejects(openZip(says(600 * MB)), { message: TOO_BIG });
  await assert.rejects(openZip(says(200 * MB, 3)), { message: TOO_BIG });
  const text = await openZip(says(MAX_TEXT + 1));
  await assert.rejects(text.text(text.entries[0]), { message: TOO_BIG });
  const file = await openZip(says(MAX_FILE + 1));
  await assert.rejects(file.blob(file.entries[0]), { message: TOO_BIG });
});

test('a zip that lies about the size is not unpacked to the end', async () => {
  const { entries, blob } = await openZip(zip([{ name: 'lie', data: zeros, size: 10 }]));
  await assert.rejects(blob(entries[0]));
});

test('a zip with too many files', async () => {
  const files = Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ name: `${i}`, data: Buffer.alloc(0) }));
  await assert.rejects(openZip(zip(files)), { message: TOO_BIG });
});

test('a decoder that says nothing is stopped', async (t) => {
  let stopped = 0;
  let made;
  globalThis.Worker = class {
    constructor() { made = this; }
    postMessage(data) { this.last = data; }
    terminate() { stopped++; }
  };
  t.after(() => delete globalThis.Worker);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const worker = startWorker('x', 'module', { silence: 100, reason: 'too long' });
  const first = worker.ask('one');
  t.mock.timers.tick(90);
  made.onmessage({ data: {} }); // it is still working
  t.mock.timers.tick(90);
  made.onmessage({ data: { id: made.last.id, result: 7 } });
  assert.equal(await first, 7);
  t.mock.timers.tick(1000); // no questions, silence is fine
  assert.equal(stopped, 0);
  const second = worker.ask('two');
  t.mock.timers.tick(100);
  await assert.rejects(second, { message: 'too long' });
  assert.equal(stopped, 1);
  await assert.rejects(worker.ask('three'), { message: 'too long' });
});
