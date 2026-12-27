// SPDX-License-Identifier: AGPL-3.0-or-later
// translation on this device with a downloaded language. it comes before DeepL, unless the reader wants DeepL
import { getLanguages, readLanguage } from '#api/languageApi.js';
import { hasTranslator } from '#api/translatorApi.js';
import { loadEngine } from './engine.js';

const KEY = 'maqros-translator';
export const DEEPL = 'deepl';
const REST_AFTER = 120000; // an open model takes about 300 MB

export const getChoice = () => localStorage.getItem(KEY) ?? '';
export const saveChoice = (choice) => localStorage.setItem(KEY, choice);

// the language that translates here, null = somebody else has to
export const pickLanguage = (languages, from, to) => languages.find((one) => one.has && one.from === from && one.to === to) ?? null;

export async function languageFor(from, to) {
  const found = pickLanguage(await getLanguages(), from, to);
  return found && getChoice() === DEEPL && (await hasTranslator()) ? null : found;
}

let open = null; // { id, translator }, never two of them
let rest;
let queue = Promise.resolve();

function close() {
  clearTimeout(rest);
  open?.translator.stop();
  open = null;
}

// one after another, so nobody closes a model that works
function inTurn(work) {
  const answer = queue.then(work);
  queue = answer.catch(() => {});
  return answer;
}

export const forgetLanguage = (id) => inTurn(() => open?.id === id && close());

export const translateHere = (language, text) => inTurn(async () => {
  const clean = text.replaceAll('\u00AD', '').replace(/\s+/g, ' ').trim();
  if (!/\p{L}/u.test(clean)) return clean; // "* * *"
  clearTimeout(rest);
  try {
    if (open?.id !== language.id) {
      close();
      const [{ startTranslator }, files] = await Promise.all([loadEngine(), readLanguage(language)]);
      open = { id: language.id, translator: await startTranslator({ ...language, files }) };
    }
    return await open.translator.translate(clean);
  } catch {
    close(); // the next text begins with a fresh one
    throw new Error('the translation on this device did not work');
  } finally {
    rest = setTimeout(() => inTurn(close), REST_AFTER);
  }
});
