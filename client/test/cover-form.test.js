// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fitOf } from '../src/utils/coverLook.js';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

test('no letters of a cover are cut off: only a picture in the form of a book fills it', () => {
  const all = (fit, sizes) => { for (const [width, height] of sizes) assert.equal(fitOf({ width, height }), fit, `${width}×${height}`); };
  all('fill', [[600, 900], [600, 915]]);
  all('edge', [[595, 842], [612, 792], [600, 800]]); // A4, a page of a textbook
  all('sides', [[600, 960], [600, 1000], [600, 1050]]);
  all('whole', [[500, 500], [900, 600], [300, 900]]);
});

test('no groove goes over a picture or over the letters of a drawn cover', () => {
  assert.doesNotMatch(css.match(/\n\.cover::after \{[^}]*\}/)[0], /5\.6%|11%/);
  const spine = Number(css.match(/--spine: ([\d.]+)cqw/)[1]);
  const [, top, right, bottom, left] = css.match(/\n\.cover-drawn \{[^}]*padding: ([\d.]+)% ([\d.]+)% ([\d.]+)% ([\d.]+)%/).map(Number);
  assert.ok(left - spine >= 7 && Math.min(top, right, bottom) >= 10, `${[top, right, bottom, left, spine]}`);
});

test('all covers have one form', () => {
  assert.match(css, /\n\.cover \{[^}]*aspect-ratio: 2 \/ 3;/);
  assert.doesNotMatch(css, /\.cover-photo[^{]*\{[^}]*(aspect-ratio|height): auto/);
});

test('the light of a press never whitens a book', () => {
  const light = css.match(/\n(\[data-press\][^{]*)\{[^}]*background-image/)[1];
  assert.match(light, /:not\(.*:has\(\.cover\)/);
});
