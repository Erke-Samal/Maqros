// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// habits of the reader, the same for all books. saved in the browser like the page settings
// break = minutes of reading before a reminder, goal = minutes a day, 0 = off
// ruler = only a few lines are bright. pace = seconds for one screen when the book moves by itself
// voice = the speed of reading aloud, 1 is the usual one
// pages = how a page is turned: slide, leaf, over, fade, none, see turns.js. turnPace = calm, usual, quick. way = 'side' or 'up', where the pages go
// awake = the screen does not go out during the reading, away = minutes without a touch when it may, 0 = never. volume = the volume buttons of a phone turn pages
// turn = 'up' a phone stays upright, 'side' the open book lies on its side, 'free' = as the phone is held
// light = how bright the screen of a phone is while a book is open, 1 to 100. 0 = as the phone wants
// evening and night = hours when the "Auto" paper changes
const DEFAULTS = { break: 25, goal: 0, evening: 19, night: 22, ruler: false, pace: 40, voice: 1, pages: 'slide', turnPace: 'usual', way: 'side', awake: true, away: 10, volume: false, turn: 'up', light: 0 };
const MORNING = 7;

export function loadHabits() {
  try {
    const { shift, ...saved } = JSON.parse(localStorage.getItem('reader-habits')) ?? {}; // shift = false were pages without motion
    return { ...DEFAULTS, ...(shift === false && { pages: 'none' }), ...saved };
  } catch {
    return DEFAULTS;
  }
}

// only an open book lies on its side, the shelf stays as it was
export const turnOutside = ({ turn }) => (turn === 'side' ? 'up' : turn);

// for a window of Android: 0 to 1, -1 = it has no wish. the eye sees a small step in the dark, so there the steps are smaller
export const windowLight = ({ light }) => (Number.isFinite(light) && light >= 1 && light <= 100 ? Math.max(0.001, (light / 100) ** 2) : -1);

export function saveHabits(habits) {
  localStorage.setItem('reader-habits', JSON.stringify(habits));
}

export function paperNow({ evening, night }, hour = new Date().getHours()) {
  if (hour < MORNING || hour >= night) return 'dark';
  return hour >= evening ? 'sepia' : 'light';
}
