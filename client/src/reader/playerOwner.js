// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one player of the system for everything that sounds. its buttons belong to the one that has started last

// the system counts the seconds itself after every order, so it needs a new one only when the sound is somewhere else
// told = { seconds, rate, playing, at }
export function hasJumped(told, seconds, now) {
  const expected = told.seconds + (told.playing ? ((now - told.at) / 1000) * told.rate : 0);
  return Math.abs(seconds - expected) > 1;
}

export function createOwner() {
  let current = null;
  return {
    is: (one) => current === one,
    isFree: () => current === null,
    take(one) {
      const before = current;
      current = one;
      // two books read aloud share one voice: the first has stopped already, and a pause would silence the second
      if (before && before !== one && !(before.voice && one.voice)) before.act('pause');
    },
    leave(one) {
      if (current !== one) return false;
      current = null;
      return true;
    },
  };
}
