// SPDX-License-Identifier: AGPL-3.0-or-later
// habits of the reader, the same for all books. saved in the browser like the page settings
// break = minutes of reading before a reminder, goal = minutes a day, 0 = off
// ruler = only a few lines are bright. pace = seconds for one screen when the book moves by itself
// voice = the speed of reading aloud, 1 is the usual one
// shift = a page moves a little to the side when it is turned
// awake = the screen does not go out during the reading. volume = the volume buttons of a phone turn pages
// evening and night = hours when the "Auto" paper changes
const DEFAULTS = { break: 25, goal: 0, evening: 19, night: 22, ruler: false, pace: 40, voice: 1, shift: true, awake: true, volume: false };
const MORNING = 7;

export function loadHabits() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('reader-habits')) };
  } catch {
    return DEFAULTS;
  }
}

export function saveHabits(habits) {
  localStorage.setItem('reader-habits', JSON.stringify(habits));
}

export function paperNow({ evening, night }, hour = new Date().getHours()) {
  if (hour < MORNING || hour >= night) return 'dark';
  return hour >= evening ? 'sepia' : 'light';
}
