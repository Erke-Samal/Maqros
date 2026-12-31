// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the license wants every file of Maqros to say where its additional terms are
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const FOLDERS = ['client/src', 'client/test', 'client/public', 'core/src', 'core/tests', 'desktop/src', 'desktop/tests', 'server/src', 'server/test', 'koreader', 'scripts', 'perf'];

test('every file with the license also names NOTICE', () => {
  const bad = [];
  let seen = 0;
  for (const folder of FOLDERS) {
    for (const name of fs.readdirSync(path.join(root, folder), { recursive: true })) {
      if (!/\.(jsx?|mjs|css|rs|lua|sh|py)$/.test(name) || name.includes('node_modules')) continue;
      const lines = fs.readFileSync(path.join(root, folder, name), 'utf8').split('\n', 3);
      const at = lines.findIndex((line) => /^\W+ SPDX-License-Identifier: AGPL-3.0-or-later/.test(line));
      if (at < 0) {
        if (/^(client\/public|scripts|perf)/.test(folder)) continue; // code of other people
        bad.push(`${folder}/${name}: no license`);
      } else if (!lines[at + 1]?.includes('see NOTICE')) bad.push(`${folder}/${name}: no NOTICE`);
      seen += 1;
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(seen > 400, String(seen));
});
