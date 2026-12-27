// SPDX-License-Identifier: AGPL-3.0-or-later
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

export function savePlace(id, { chapter, minutes }) {
  const others = load().filter((one) => one.id !== String(id)).slice(0, KEPT - 1);
  const place = { id: String(id), chapter: chapter?.trim() ?? '', minutes: Number.isFinite(minutes) ? Math.round(minutes) : null };
  try {
    localStorage.setItem(KEY, JSON.stringify([place, ...others]));
  } catch { /* no room, the library shows only the percent */ }
}

export const placeOf = (id) => load().find((one) => one.id === String(id)) ?? { chapter: '', minutes: null };
