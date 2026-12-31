// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the chapter and the time to the end of the last opened books, for the library. the exact place itself is in the database
const KEY = 'last-places';
const KEPT = 30;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(saved) ? saved.filter((one) => one && typeof one === 'object') : [];
  } catch {
    return [];
  }
}

export function savePlace(id, { chapter, minutes, progress }) {
  const others = load().filter((one) => one.id !== String(id)).slice(0, KEPT - 1);
  const place = { id: String(id), chapter: chapter?.trim() ?? '', minutes: Number.isFinite(minutes) ? Math.round(minutes) : null, progress };
  try {
    localStorage.setItem(KEY, JSON.stringify([place, ...others]));
  } catch { /* no room, the library shows only the percent */ }
}

// a book that was read further on another device has a new percent, the chapter and the time from here are old then
export function placeOf({ id, progress }) {
  const place = load().find((one) => one.id === String(id));
  return place && Math.abs(place.progress - progress) < 0.005 ? place : { chapter: '', minutes: null };
}
