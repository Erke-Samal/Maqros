// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// where the sound of every book has started and stopped, on this device only: a reader finds there where they fell asleep
import { GAINS } from './loud.js';

const KEY = 'listen-places';
const KEPT = 30; // books

function all() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(saved) ? saved.filter((one) => Array.isArray(one?.list)) : [];
  } catch {
    return [];
  }
}

export const bookPlaces = {
  load: (id) => all().find((one) => one.id === id)?.list ?? [],
  save(id, list) {
    try {
      localStorage.setItem(KEY, JSON.stringify([{ id, list }, ...all().filter((one) => one.id !== id)].slice(0, KEPT)));
    } catch { /* no room, the sound itself does not need it */ }
  },
};

// how much louder a quiet recording is, also only here: a phone and a computer are not loud in the same way
const GAINS_KEY = 'listen-gains';

function allGains() {
  try {
    const saved = JSON.parse(localStorage.getItem(GAINS_KEY));
    return Object.fromEntries(Object.entries(saved ?? {}).filter(([, gain]) => GAINS.includes(gain)));
  } catch {
    return {};
  }
}

export const bookGains = {
  load: (id) => allGains()[id] ?? 1,
  save(id, gain) {
    const { [id]: _old, ...others } = allGains();
    try {
      localStorage.setItem(GAINS_KEY, JSON.stringify(gain === 1 ? others : { ...others, [id]: gain }));
    } catch { /* no room, it is louder until the program closes */ }
  },
};
