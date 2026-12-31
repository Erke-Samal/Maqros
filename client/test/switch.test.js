// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSwitch } from '../src/utils/switch.js';

const soon = () => new Promise((resolve) => setTimeout(resolve, 5));

test('turns go one after another and the last wish wins', async () => {
  const done = [];
  const set = createSwitch(async (on) => { await soon(); done.push(on); });
  const first = set(true);
  set(false);
  set(true);
  set(false);
  await first;
  assert.deepEqual(done, [true, false]);
  await set(false);
  assert.deepEqual(done, [true, false]); // nothing to do
});

test('what was refused or taken back is asked again', async () => {
  let tries = 0;
  let take;
  const set = createSwitch(async (on, lost) => {
    tries += 1;
    take = lost;
    if (tries === 1) throw new Error('no press yet');
  });
  await set(true);
  await set(true);
  await set(true);
  assert.equal(tries, 2);
  take();
  await set(true);
  assert.equal(tries, 3);
});
