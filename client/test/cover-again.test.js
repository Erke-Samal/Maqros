// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import test from 'node:test';
import assert from 'node:assert/strict';
import { sameCover } from '../src/utils/coverAgain.js';

const flat = (value) => new Uint8Array(16 * 24).fill(value);
test('the same picture after another jpeg is the same cover', () => assert.ok(sameCover(flat(100), flat(108))));
test('a cover chosen by the reader is another picture', () => assert.ok(!sameCover(flat(100), flat(140))));
test('an empty answer is never the same', () => assert.ok(!sameCover(new Uint8Array(), new Uint8Array())));
