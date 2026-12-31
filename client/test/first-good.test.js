// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { firstGood } from '../src/utils/firstGood.js';

const after = (ms, answer) => new Promise((resolve, reject) => setTimeout(() => (answer instanceof Error ? reject(answer) : resolve(answer)), ms));

test('the next one is asked when the last has failed or is slow', async () => {
  const run = async (answers, slow = 30) => {
    const asked = [];
    const got = await firstGood(Object.keys(answers), (name) => { asked.push(name); return after(...answers[name]); }, slow).catch((err) => err.message);
    return [got, asked.join('')];
  };
  assert.deepEqual(await run({ a: [1, 'A'], b: [1, 'B'] }), ['A', 'a']);
  assert.deepEqual(await run({ a: [1, new Error('no')], b: [1, 'B'], c: [1, 'C'] }), ['B', 'ab']);
  assert.deepEqual(await run({ a: [500, 'A'], b: [1, 'B'], c: [1, 'C'] }), ['B', 'ab']);
  assert.deepEqual(await run({ a: [60, 'A'], b: [400, 'B'] }), ['A', 'ab']); // slow, but still the first
  assert.deepEqual(await run({ a: [60, 'A'], b: [1, new Error('no')] }), ['A', 'ab']);
  assert.deepEqual(await run({ a: [50, new Error('late')], b: [1, new Error('no')] }), ['late', 'ab']);
  assert.deepEqual(await run({}), ['nothing to ask', '']);
});
