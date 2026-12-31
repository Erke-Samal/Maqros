// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a wrong name draws an empty place, and nobody hears about it
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const src = new URL('../src/', import.meta.url);

test('every icon that is asked for is drawn', () => {
  const drawn = new Set([...readFileSync(new URL('components/Icon.jsx', src), 'utf8').matchAll(/^ {2}'?([a-z][\w-]*)'?: /gm)].map(([, name]) => name));
  const wrong = [];
  let found = 0;
  for (const file of readdirSync(src, { recursive: true }).filter((name) => /\.jsx?$/.test(name))) {
    const text = readFileSync(new URL(file, src), 'utf8');
    for (const [, inJsx, inObject, inUndo] of text.matchAll(/<Icon name="([\w-]+)"|\bicon: '([\w-]+)'|offerUndo\(t\('[^']+'\), '([\w-]+)'/g)) {
      found += 1;
      if (!drawn.has(inJsx ?? inObject ?? inUndo)) wrong.push(`${file}: ${inJsx ?? inObject ?? inUndo}`);
    }
  }
  assert.ok(found > 50, `only ${found} are found, the search is wrong`);
  assert.deepEqual(wrong, []);
});
