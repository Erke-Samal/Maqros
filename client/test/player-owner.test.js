// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOwner, hasJumped } from '../src/reader/playerOwner.js';

const one = (voice) => ({ voice, heard: [], act(what) { this.heard.push(what); } });

test('an audiobook that starts pauses the voice, and the voice pauses the audiobook', () => {
  const owner = createOwner();
  const voice = one(true);
  const audio = one(false);
  owner.take(voice);
  owner.take(audio);
  assert.deepEqual(voice.heard, ['pause']);
  assert.ok(owner.is(audio));
  owner.take(voice);
  assert.deepEqual(audio.heard, ['pause']);
  assert.ok(owner.is(voice));
});

test('two books read aloud share one voice, the first is not told to be silent', () => {
  const owner = createOwner();
  const [first, second] = [one(true), one(true)];
  owner.take(first);
  owner.take(second);
  assert.deepEqual(first.heard, []);
  assert.ok(owner.is(second));
});

test('who has the player already is not paused by itself', () => {
  const owner = createOwner();
  const audio = one(false);
  owner.take(audio);
  owner.take(audio);
  assert.deepEqual(audio.heard, []);
});

test('only the owner can give the player back', () => {
  const owner = createOwner();
  const [voice, audio] = [one(true), one(false)];
  owner.take(audio);
  assert.equal(owner.leave(voice), false);
  assert.ok(owner.is(audio));
  assert.equal(owner.leave(audio), true);
  assert.ok(owner.isFree());
});

test('the system counts the seconds itself and is told only about jumps', () => {
  const told = { seconds: 100, rate: 1.5, playing: true, at: 0 };
  assert.equal(hasJumped(told, 115.2, 10_000), false);
  assert.equal(hasJumped(told, 145, 10_000), true);
  assert.equal(hasJumped(told, 100, 10_000), true); // it is loading and stands
  assert.equal(hasJumped({ ...told, playing: false }, 100, 10_000), false);
  assert.equal(hasJumped({ ...told, playing: false }, 85, 10_000), true);
});
