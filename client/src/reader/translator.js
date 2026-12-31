// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// translation without leaving the book. first the downloaded languages, then the translator inside Chrome (free, works on this computer),
// then DeepL with the key of the reader. if all are missing: the models that can be downloaded and Google Translate
import { translateOnServer } from '#api/wordsApi.js';
import { locale, t } from '../i18n/index.js';
import { cutText } from './cutText.js';
import { translateHere, wayFor } from './ownTranslator.js';
import { base, languageOfText } from './sentences.js';

const FIRST = ['ru', 'kk', 'en'];
const OTHERS = ['af', 'ar', 'az', 'be', 'bg', 'bn', 'bs', 'ca', 'cs', 'da', 'de', 'el', 'es', 'et', 'eu', 'fa', 'fi', 'fr', 'gl', 'gu', 'he', 'hi', 'hr', 'hu', 'id', 'is', 'it', 'ja', 'kn', 'ko', 'lt', 'lv', 'ml', 'mr', 'ms', 'nb', 'nl', 'pl', 'pt', 'ro', 'sk', 'sl', 'sq', 'sr', 'sv', 'ta', 'te', 'th', 'tl', 'tr', 'ug', 'uk', 'ur', 'vi', 'zh'];
const KNOWN = new Set([...FIRST, ...OTHERS]);

const NAMELESS = { be: 'Belarusian', bs: 'Bosnian', ug: 'Uyghur' }; // the phone has no names for them
export function languageName(code) {
  if (!code) return '';
  const name = new Intl.DisplayNames([locale()], { type: 'language' }).of(code);
  return name === code && NAMELESS[code] ? t(NAMELESS[code]) : name;
}
export const languageOptions = () => [
  ...FIRST.map((code) => [code, languageName(code)]),
  ...OTHERS.map((code) => [code, languageName(code)]).sort(([, a], [, b]) => a.localeCompare(b, locale())),
];

// into which language: the last chosen one, if the text is not in it already
export function getTarget(from) {
  const saved = [localStorage.getItem('translate-to'), localStorage.getItem('translate-to-2')];
  return [...saved, ...navigator.languages.map(base), locale(), 'en', 'ru'].find((code) => KNOWN.has(code) && code !== from);
}
export function saveTarget(code) {
  const old = localStorage.getItem('translate-to');
  if (old && old !== code) localStorage.setItem('translate-to-2', old);
  localStorage.setItem('translate-to', code);
}

const GOOGLE = { nb: 'no', he: 'iw', zh: 'zh-CN' };
const LONGEST_LINK = 5000; // the page of Google takes no more
export const googleUrl = (text, to, from) =>
  `https://translate.google.com/?${new URLSearchParams({ sl: from ? GOOGLE[from] ?? from : 'auto', tl: GOOGLE[to] ?? to, op: 'translate', text: text.slice(0, LONGEST_LINK) })}`;

let detector;
async function detect(text) {
  if (!('LanguageDetector' in window)) return '';
  try {
    detector ??= await window.LanguageDetector.create();
    const [best] = await detector.detect(text);
    return best && best.detectedLanguage !== 'und' && best.confidence > 0.5 ? base(best.detectedLanguage) : '';
  } catch {
    return '';
  }
}

const ready = new Map(); // 'en-ru' -> Translator of Chrome

async function inBrowser(text, from, to, onProgress) {
  if (!('Translator' in window) || !from || from === to) return null;
  const pair = { sourceLanguage: from, targetLanguage: to };
  const key = `${from}-${to}`;
  try {
    if (!ready.has(key)) {
      if ((await window.Translator.availability(pair)) === 'unavailable') return null;
      ready.set(key, await window.Translator.create({
        ...pair,
        monitor: (m) => m.addEventListener('downloadprogress', (e) => onProgress(e.loaded)), // only the first time
      }));
    }
    const lines = [];
    for (const line of cutText(text)) {
      const parts = [];
      for (const part of line) parts.push(await ready.get(key).translate(part));
      lines.push(parts.join(' '));
    }
    return { text: lines.join('\n'), lang: from };
  } catch {
    return null; // the server can try
  }
}

const cache = new Map(); // the same word again = no waiting

// bookLang = language written in the book, context = the sentence: one word is too short to guess a language,
// from = the language that the reader has chosen, otherwise it is found out.
// gives { text, lang }. without a translator { lang, way }: the models that would do it, null = there are none. { lang, same } = nothing to do
export async function translate({ text, context, bookLang, from, to, onProgress }) {
  const clean = text.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  const real = from || languageOfText(context?.includes(clean) ? context : clean, bookLang); // the models are only for one language, so the letters decide
  if (real === to) return { lang: real, same: true };
  const { way, ready: isHere } = await wayFor(real, to);
  const key = `${isHere ? way.map((one) => one.id).join() : ''}|${from ?? ''}|${to}|${bookLang}|${clean}`;
  if (cache.has(key)) return cache.get(key);
  if (isHere) {
    const result = { text: await translateHere(way, clean), lang: real };
    cache.set(key, result);
    return result;
  }
  const source = from || (await detect(context || clean)) || real;
  let result = await inBrowser(clean, source, to, onProgress);
  if (!result) {
    try {
      result = await translateOnServer({ text: clean, from: from || base(bookLang), to });
    } catch (err) {
      if (err.status === 503) return { lang: real, way };
      throw err;
    }
  }
  cache.set(key, result);
  return result;
}
