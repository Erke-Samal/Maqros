// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// makes a quiet recording louder. <audio> itself can not go over 1, so then its sound goes through Web Audio.
// the sound needs crossOrigin, otherwise Web Audio gives silence
export const GAINS = [1, 1.5, 2];

export function createLoud(sound, newContext = () => new AudioContext()) {
  let gain = 1;
  let volume = 1;
  let context = null;
  let node = null; // null = the sound goes straight to the system
  let isJoining = false;

  function tell() {
    if (node) node.gain.value = gain * volume;
    // WebKit does not hear the volume of an <audio> that goes through Web Audio, and Chromium does
    sound.volume = node ? 1 : volume;
  }

  // a page that was not touched yet may not start Web Audio. an <audio> that is joined to a silent one is silent too,
  // so it is joined only after the start, and there is no way back
  async function join() {
    if (node || isJoining) return;
    isJoining = true;
    try {
      context ??= newContext();
      await context.resume();
      const louder = context.createGain();
      const limit = context.createDynamicsCompressor(); // loud words would crackle
      Object.assign(limit.threshold, { value: -3 });
      Object.assign(limit.knee, { value: 0 });
      Object.assign(limit.ratio, { value: 20 });
      Object.assign(limit.attack, { value: 0.003 });
      Object.assign(limit.release, { value: 0.25 });
      louder.connect(limit).connect(context.destination);
      context.createMediaElementSource(sound).connect(louder);
      node = louder;
      tell();
      if (sound.paused) rest();
    } catch { /* it sounds as it is */ } finally {
      isJoining = false;
    }
  }

  function rest() {
    if (node) context.suspend().catch(() => {}); // otherwise it counts silence all the time
  }

  sound.addEventListener('play', () => {
    if (node) context.resume().catch(() => {});
    else if (gain > 1) join();
  });
  sound.addEventListener('pause', rest);

  return {
    setGain(value) {
      gain = value;
      tell();
      if (gain > 1 && !sound.paused) join();
    },
    setVolume(value) {
      volume = value;
      tell();
    },
  };
}
