// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isWhole } from '../src/utils/coverLook.js';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

test('a cover of a book fills the form, a square or a wide picture is shown whole', () => {
  // 2:3, a thin paperback, A4 and a page of a textbook lose only a narrow edge
  for (const [width, height] of [[600, 900], [600, 960], [595, 842], [612, 792]]) assert.equal(isWhole({ width, height }), false, `${width}×${height}`);
  for (const [width, height] of [[500, 500], [900, 600], [300, 900]]) assert.equal(isWhole({ width, height }), true, `${width}×${height}`);
});

test('all covers have one form', () => {
  assert.match(css, /\n\.cover \{[^}]*aspect-ratio: 2 \/ 3;/);
  assert.doesNotMatch(css, /\.cover-photo[^{]*\{[^}]*(aspect-ratio|height): auto/);
});

test('the light of a press never whitens a book', () => {
  const light = css.match(/\n(\[data-press\][^{]*)\{[^}]*background-image/)[1];
  assert.match(light, /:not\(.*:has\(\.cover\)/);
});
