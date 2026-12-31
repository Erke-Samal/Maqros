// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { isTime, newsFor } from '../src/utils/updates.js';

const HOUR = 60 * 60 * 1000;

test('a new version is asked about once a day, and never when it is switched off', () => {
  const now = Date.now();
  assert.ok(isTime({}, now));
  assert.ok(!isTime({ asked: now - 23 * HOUR }, now));
  assert.ok(isTime({ asked: now - 24 * HOUR }, now));
  assert.ok(isTime({ asked: now + HOUR }, now), 'the clock was moved back');
  assert.ok(!isTime({ auto: false }, now));
});

test('after the update the news are old', () => {
  const saved = { news: { version: '0.2.0' }, from: '0.1.0' };
  assert.equal(newsFor(saved, '0.1.0').version, '0.2.0');
  assert.equal(newsFor(saved, '0.2.0'), null);
  assert.equal(newsFor({}, '0.1.0'), null);
});
