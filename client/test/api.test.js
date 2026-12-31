// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the pages don't know where the data comes from, so the site and the app must offer the same functions
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const api = path.join(import.meta.dirname, '../src/api');
const inside = { http: ['bookCache.js', 'client.js'], local: ['client.js'] }; // nobody outside the folder uses them

function exportsOf(file) {
  const code = fs.readFileSync(file, 'utf8');
  const named = [...code.matchAll(/^export (?:async )?(?:const|function|class) (\w+)/gm)].map(([, name]) => name);
  const listed = [...code.matchAll(/^export \{([^}]+)\}/gm)].flatMap(([, list]) => list.split(',').map((name) => name.trim()));
  return [...named, ...listed].sort();
}

const filesOf = (kind) => fs.readdirSync(path.join(api, kind)).filter((file) => !inside[kind].includes(file)).sort();

test('the site and the app have the same api', () => {
  assert.deepEqual(filesOf('local'), filesOf('http'));
  for (const file of filesOf('http')) {
    const names = exportsOf(path.join(api, 'http', file));
    assert.ok(names.length > 0, file);
    assert.deepEqual(exportsOf(path.join(api, 'local', file)), names, file);
  }
});

test('the commands of the page exist, and the window is allowed to use them', () => {
  const root = path.join(import.meta.dirname, '../..');
  const used = [...filesOf('local'), 'client.js'].flatMap((file) =>
    [...fs.readFileSync(path.join(api, 'local', file), 'utf8').matchAll(/(?:ask|sendBytes)\('(\w+)'/g)].map(([, name]) => name));
  const allowed = JSON.parse(fs.readFileSync(path.join(root, 'desktop/capabilities/main.json'))).permissions;
  const asPermission = (name) => `allow-${name.replaceAll('_', '-')}`;
  const button = ['core:app:allow-register-listener', 'core:app:allow-remove-listener']; // Back of a phone
  assert.deepEqual([...new Set(used)].map(asPermission).concat(button).sort(), [...allowed].sort());
});
