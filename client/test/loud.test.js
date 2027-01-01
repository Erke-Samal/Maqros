// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { createLoud } from '../src/listen/loud.js';

const settle = () => new Promise((done) => setImmediate(done));

// Web Audio without a sound: it remembers what is connected
function start({ isStuck = false, isBroken = false } = {}) {
  const world = { contexts: [] };
  const node = (kind) => ({
    kind, gain: { value: 1 }, threshold: {}, knee: {}, ratio: {}, attack: {}, release: {},
    connect(next) { this.next = next; return next; },
  });
  class Context {
    state = 'suspended';
    destination = node('end');
    sources = 0;
    constructor() {
      if (isBroken) throw new Error('no sound card');
      world.contexts.push(this);
    }
    createGain() { this.gain = node('gain'); return this.gain; }
    createDynamicsCompressor() { return node('limit'); }
    createMediaElementSource() { this.sources += 1; this.source = node('source'); return this.source; }
    async resume() { if (isStuck) await new Promise(() => {}); this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
  }
  const sound = Object.assign(new EventTarget(), { volume: 1, paused: true });
  world.sound = sound;
  world.loud = createLoud(sound, () => new Context());
  world.press = async (what) => { sound.paused = what === 'pause'; sound.dispatchEvent(new Event(what)); await settle(); };
  return world;
}

test('a recording that is loud enough goes straight to the system', async () => {
  const w = start();
  w.loud.setGain(1);
  await w.press('play');
  w.loud.setVolume(0.5);
  assert.equal(w.contexts.length, 0);
  assert.equal(w.sound.volume, 0.5);
});

test('a quiet one goes through the gain, with a limit for the loud words', async () => {
  const w = start();
  w.loud.setGain(2);
  assert.equal(w.contexts.length, 0, 'nothing before the sound');
  await w.press('play');
  const [context] = w.contexts;
  assert.equal(context.gain.gain.value, 2);
  assert.deepEqual([context.source.next.kind, context.gain.next.kind, context.gain.next.next.kind], ['gain', 'limit', 'end']);
});

// WebKit does not hear the volume of an <audio> that goes through the gain, Chromium does
test('the timer fades a louder recording too, and only once', async () => {
  const w = start();
  w.loud.setVolume(0.8);
  w.loud.setGain(2);
  await w.press('play');
  assert.deepEqual([w.contexts[0].gain.gain.value, w.sound.volume], [1.6, 1]);
  w.loud.setVolume(0.5);
  assert.deepEqual([w.contexts[0].gain.gain.value, w.sound.volume], [1, 1]);
});

test('the gain is changed while it plays, and one <audio> gets one source', async () => {
  const w = start();
  await w.press('play');
  w.loud.setGain(1.5);
  await settle();
  w.loud.setGain(1);
  await settle();
  w.loud.setGain(2);
  await settle();
  assert.equal(w.contexts.length, 1);
  assert.equal(w.contexts[0].sources, 1);
  assert.equal(w.contexts[0].gain.gain.value, 2);
});

test('nothing is counted while it is silent', async () => {
  const w = start();
  w.loud.setGain(2);
  await w.press('play');
  await w.press('pause');
  assert.equal(w.contexts[0].state, 'suspended');
  await w.press('play');
  assert.equal(w.contexts[0].state, 'running');
});

test('without Web Audio the recording sounds as it is', async () => {
  for (const trouble of [{ isStuck: true }, { isBroken: true }]) {
    const w = start(trouble);
    w.loud.setGain(2);
    await w.press('play');
    w.loud.setVolume(0.5);
    assert.equal(w.contexts[0]?.sources ?? 0, 0);
    assert.equal(w.sound.volume, 0.5);
  }
});
