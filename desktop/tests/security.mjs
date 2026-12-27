// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test desktop/tests/security.mjs
// fixtures/evil.epub tries to reach the commands of the app in every way a book can: scripts, onload, onerror, svg,
// iframes, a form and links. each attack adds a thought and writes its name to window.hacked
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { open, tempDir } from './page.mjs';

test('a book can not use the commands of the app', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(import.meta.dirname, 'fixtures/evil.epub'));
  await app.read('Evil');
  const page = await app.run(`await sleep(500);
    const { doc } = view().renderer.getContents()[0];
    const text = doc.body.textContent.replaceAll('\\u00ad', ''); // without the hyphens of the app
    for (const id of ['js', 'blank', 'file', 'top', 'form']) { doc.getElementById(id)?.click(); await sleep(150); }
    await sleep(500);
    return { text, path: location.pathname, hacked: window.hacked ?? '', notes: (await core('notes')).length };`);
  assert.match(page.text, /still readable/); // the book itself opens
  assert.match(page.path, /^\/read\//); // and the app is still here
  assert.deepEqual([page.hacked, page.notes], ['', 0]);

  // the same attack from the app itself works, so the test would see it
  const control = await app.run(`await window.top.__TAURI_INTERNALS__.invoke('add_note', { note: { kind: 'thought', text: 'control' } });
    return (await core('notes')).length;`);
  assert.equal(control, 1);
});
