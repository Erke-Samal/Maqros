// SPDX-License-Identifier: AGPL-3.0-or-later
// habits of the reader, the same for all books. saved in the browser like the page settings
// break = minutes of reading before a reminder, goal = minutes a day, 0 = off
// ruler = only a few lines are bright. pace = seconds for one screen when the book moves by itself
// voice = the speed of reading aloud, 1 is the usual one
// shift = a page moves a little to the side when it is turned
// awake = the screen does not go out during the reading, away = minutes without a touch when it may, 0 = never. volume = the volume buttons of a phone turn pages
// turn = 'up' a phone stays upright, 'side' the open book lies on its side, 'free' = as the phone is held
// evening and night = hours when the "Auto" paper changes
const DEFAULTS = { break: 25, goal: 0, evening: 19, night: 22, ruler: false, pace: 40, voice: 1, shift: true, awake: true, away: 10, volume: false, turn: 'up' };
const MORNING = 7;

export function loadHabits() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('reader-habits')) };
  } catch {
    return DEFAULTS;
  }
}

// only an open book lies on its side, the shelf stays as it was
export const turnOutside = ({ turn }) => (turn === 'side' ? 'up' : turn);

export function saveHabits(habits) {
  localStorage.setItem('reader-habits', JSON.stringify(habits));
}

export function paperNow({ evening, night }, hour = new Date().getHours()) {
  if (hour < MORNING || hour >= night) return 'dark';
  return hour >= evening ? 'sepia' : 'light';
}
