// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// which voice reads which language. a downloaded one comes before the voice of the system
import { getVoices } from '#api/voiceApi.js';

const KEY = 'maqros-voices'; // { kk: 'raya', ru: 'system' }
export const SYSTEM = 'system';

let list;

export function loadVoices() {
  list = getVoices();
  list.catch(() => { list = null; }); // the next sentence asks again
  return list;
}

function chosen() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
}

export const chooseVoice = (lang, id) => localStorage.setItem(KEY, JSON.stringify({ ...chosen(), [lang]: id }));

// the id of the voice, null = the system speaks
export function pickVoice(voices, lang, choice = chosen()) {
  const mine = voices.filter((voice) => voice.has && voice.lang === lang);
  if (choice[lang] === SYSTEM) return null;
  return (mine.find(({ id }) => id === choice[lang]) ?? mine[0])?.id ?? null;
}

export async function voiceFor(lang) {
  try {
    return pickVoice(await (list ?? loadVoices()), lang);
  } catch {
    return null;
  }
}
