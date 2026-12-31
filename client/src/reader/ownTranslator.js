// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// translation on this device with downloaded languages. it comes before DeepL, unless the reader wants DeepL
import { getLanguages, readLanguage } from '#api/languageApi.js';
import { hasTranslator } from '#api/translatorApi.js';
import { cutText } from './cutText.js';
import { loadEngine } from './engine.js';

const KEY = 'maqros-translator';
export const DEEPL = 'deepl';
const REST_AFTER = 120000; // an open model takes about 300 MB
const AT_ONCE = (globalThis.navigator?.deviceMemory ?? 8) >= 4 ? 2 : 1; // two of them for a way through English

export const getChoice = () => localStorage.getItem(KEY) ?? '';
export const saveChoice = (choice) => localStorage.setItem(KEY, choice);

// every model knows English and one more language, so from German to Russian the text goes through English.
// gives the models one after another, also those that are not downloaded yet. null = there is no way
export function findWay(languages, from, to) {
  if (!from || from === to) return null;
  const find = (a, b) => languages.find((one) => one.from === a && one.to === b);
  const direct = find(from, to);
  if (direct) return [direct];
  const way = [find(from, 'en'), find('en', to)];
  return way.every(Boolean) ? way : null;
}

export const isReady = (way) => Boolean(way?.every((one) => one.has));

// gives { way, ready }. ready = this device translates, otherwise somebody else has to
export async function wayFor(from, to) {
  const way = findWay(await getLanguages(), from, to);
  const ready = isReady(way) && !(getChoice() === DEEPL && (await hasTranslator()));
  return { way, ready };
}

let open = []; // [{ id, translator }], the last used one is the last
let rest;
let queue = Promise.resolve();

function close(id) {
  for (const one of open) if (!id || one.id === id) one.translator.stop();
  open = id ? open.filter((one) => one.id !== id) : [];
  if (!open.length) clearTimeout(rest);
}

// one after another, so nobody closes a model that works
function inTurn(work) {
  const answer = queue.then(work);
  queue = answer.catch(() => {});
  return answer;
}

export const forgetLanguage = (id) => inTurn(() => close(id));

async function take(language) {
  let one = open.find(({ id }) => id === language.id);
  if (!one) {
    while (open.length >= AT_ONCE) close(open[0].id);
    const [{ startTranslator }, files] = await Promise.all([loadEngine(), readLanguage(language)]);
    one = { id: language.id, translator: await startTranslator({ ...language, files }) };
  }
  open = [...open.filter(({ id }) => id !== language.id), one];
  return one.translator;
}

export const translateHere = (way, text) => inTurn(async () => {
  clearTimeout(rest);
  try {
    let now = cutText(text);
    for (const language of way) {
      const translator = await take(language);
      const next = [];
      for (const line of now) {
        const parts = [];
        for (const part of line) parts.push(/\p{L}/u.test(part) ? await translator.translate(part) : part); // "* * *"
        next.push(parts);
      }
      now = next;
    }
    const space = /^(zh|ja)/.test(way.at(-1).to) ? '' : ' ';
    return now.map((line) => line.map((part) => part.trim()).join(space)).join('\n');
  } catch {
    close(); // the next text begins with a fresh one
    throw new Error('the translation on this device did not work');
  } finally {
    rest = setTimeout(() => inTurn(() => close()), REST_AFTER);
  }
});
