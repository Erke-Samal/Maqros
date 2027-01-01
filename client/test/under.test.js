// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { pageShelf } from '../src/utils/under.js';

test('the page before this one is remembered with its place', () => {
  const pages = pageShelf(3);
  pages.leave('library', { idx: 0, scroll: 700 });
  pages.arrive(1);
  assert.deepEqual(pages.before(1), { node: 'library', idx: 0, scroll: 700 });
  assert.equal(pages.before(0), undefined);
  assert.equal(pages.before(3), undefined, 'a page that was not seen is not guessed');
});

test('after Back the pages ahead are forgotten, and only a few are kept at all', () => {
  const pages = pageShelf(3);
  for (let idx = 0; idx < 6; idx += 1) pages.leave(`page ${idx}`, { idx, scroll: 0 });
  pages.arrive(6);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((idx) => pages.before(idx + 1)?.node), [undefined, undefined, undefined, 'page 3', 'page 4', 'page 5']);
  pages.arrive(4);
  assert.equal(pages.before(4).node, 'page 3');
  assert.equal(pages.before(5), undefined);
});
