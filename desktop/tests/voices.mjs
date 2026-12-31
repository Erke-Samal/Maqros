// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/voices.mjs, voices that are downloaded, from a site on this computer.
// VOICES=<folder with vits-piper-kk_KZ-raya-x_low.tar.bz2 of sherpa-onnx> also tries a real one, into a file and not aloud
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { open, tempDir } from './page.mjs';

const RAYA = 'vits-piper-kk_KZ-raya-x_low.tar.bz2';

async function start(t, serve) {
  const dir = tempDir(t);
  const heard = path.join(dir, 'heard');
  fs.writeFileSync(heard, '');
  const asked = [];
  const server = http.createServer((request, answer) => {
    asked.push(request.url);
    serve(answer, request.url);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const env = { MAQROS_TEST_VOICES: `http://127.0.0.1:${server.address().port}/`, MAQROS_TEST_SOUND: heard };
  const app = await open(dir, { env });
  const run = (js) => app.run(`
    const row = (id) => $('[data-voice="' + id + '"]');
    const button = (id, name) => [...(row(id)?.querySelectorAll('button') ?? [])].find((one) => one.textContent === name && !one.disabled);
    const press = async (id, name) => (await until(() => button(id, name), 30000)).click();
    const settings = async () => { await click('a[href="/settings"]'); await tab('Languages and voices'); await until(() => row('raya')); };
    ${js}`);
  // [voice, seconds, loudness, text]
  const lines = () => fs.readFileSync(heard, 'utf8').split('\n').filter(Boolean).map((line) => line.split('|'));
  return { app, dir, run, asked, lines };
}

test('a wrong file is not taken and a download can be cancelled', { timeout: 60000 }, async (t) => {
  let slow = false;
  const it = await start(t, (answer) => {
    if (slow) answer.write('a');
    else answer.end('this is not a voice');
  });
  const error = await it.run(`await settings(); await press('raya', 'Download'); return (await until(() => $('.own-voices [role=alert]'))).textContent;`);
  assert.match(error, /came with mistakes/);
  assert.deepEqual(it.asked, [`/${RAYA}`]);
  slow = true;
  await it.run(`await press('raya', 'Download'); await until(() => row('raya').querySelector('progress')); if (!button('denis', 'Download')) await press('raya', 'Cancel');
    await until(() => button('raya', 'Download')); if ($('.own-voices [role=alert]')) throw new Error('an error stays');`);
  assert.deepEqual(fs.readdirSync(path.join(it.dir, 'voices')).filter((name) => !name.endsWith('.part')), []);
});

test('a real voice reads a kazakh book', { skip: !process.env.VOICES && 'no VOICES', timeout: 100000 }, async (t) => {
  const it = await start(t, (answer, url) => fs.createReadStream(path.join(process.env.VOICES, path.basename(url))).pipe(answer));
  await it.run(`await settings(); await press('raya', 'Download'); await press('raya', 'Listen'); await until(() => $('.own-voices select'));`);
  if (process.env.SHOTS) {
    await it.run(`$('.own-voices').scrollIntoView();`);
    await it.app.screenshot(path.join(process.env.SHOTS, 'voices.png'));
  }
  await it.run(`await sleep(6000);`);
  const sample = it.lines();
  assert.equal(sample[0][3], 'Қайырлы күн! Мен сізге кітапты дауыстап оқып беремін.');
  assert.ok(sample.every(([id, seconds, loud]) => id === 'raya' && seconds > 0.3 && loud > 0.05), JSON.stringify(sample));

  await it.run(`await click('a[href="/library"]'); await until(() => $('.library'));`);
  await it.app.add(path.join(import.meta.dirname, 'files/kazakh.txt'));
  await it.app.read((await it.app.run('return titles()'))[0]);
  const before = sample.length;
  const key = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', bubbles: true, cancelable: true }));`;
  await it.run(`${key} await until(() => $('.auto-bar')); await sleep(9000);`);
  const read = it.lines().slice(before).filter(([, , , text]) => text);
  assert.ok(read.length > 1, `it read ${JSON.stringify(read)}`);
  assert.equal(new Set(read.map(([, , , text]) => text)).size, read.length, 'nothing is read twice');
  await it.run(`${key} await until(() => !$('.auto-bar')); await sleep(1500);`);
  const count = it.lines().length;
  await it.run(`await sleep(2500);`);
  assert.equal(it.lines().length, count, 'it is silent');

  // after the voice is deleted nothing of it stays
  await it.app.toShelf();
  await it.run(`await settings(); await press('raya', 'Delete'); await click('dialog .btn-danger, [role=alertdialog] .btn-danger, [role=dialog] .btn-danger'); await until(() => button('raya', 'Download'));`);
  assert.deepEqual(fs.readdirSync(path.join(it.dir, 'voices')), []);
});
