// SPDX-License-Identifier: AGPL-3.0-or-later
// translation without leaving the book. first a downloaded language, then the translator inside Chrome (free, works on this computer),
// then my server if it has a translator in .env. if both are missing: a link to Google Translate
import { translateOnServer } from '#api/wordsApi.js';
import { locale } from '../i18n/index.js';
import { languageFor, translateHere } from './ownTranslator.js';
import { languageOf } from './sentences.js';

const LANGUAGES = ['ru', 'kk', 'en', 'de', 'fr', 'es', 'it', 'pt', 'tr', 'uk', 'pl', 'zh', 'ja', 'ko', 'ar'];
export const languageName = (code) => (code ? new Intl.DisplayNames([locale()], { type: 'language' }).of(code) : '');
export const languageOptions = () => LANGUAGES.map((code) => [code, languageName(code)]);

const base = (name) => name.toLowerCase().split('-')[0];

// my language is the first one in the browser that is not English
export function getTarget() {
  const mine = navigator.languages.map(base).find((code) => code !== 'en' && LANGUAGES.includes(code));
  return localStorage.getItem('translate-to') ?? mine ?? 'en';
}
export const saveTarget = (code) => localStorage.setItem('translate-to', code);

export const googleUrl = (text, to) =>
  `https://translate.google.com/?${new URLSearchParams({ sl: 'auto', tl: to, op: 'translate', text: text.slice(0, 2000) })}`;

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
    return { text: await ready.get(key).translate(text), lang: from };
  } catch {
    return null; // the server can try
  }
}

const cache = new Map(); // the same word again = no waiting

// bookLang = language written in the book, context = the sentence: one word is too short to guess a language
// gives { text, lang }, or null when there is no translator at all
export async function translate({ text, context, bookLang, to, onProgress }) {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 2000);
  const real = languageOf(clean, bookLang); // the models are only for one language, so the letters decide
  const own = await languageFor(real, to);
  const key = `${own?.id ?? ''}|${to}|${bookLang}|${clean}`;
  if (cache.has(key)) return cache.get(key);
  if (own) {
    const result = { text: await translateHere(own, clean), lang: real };
    cache.set(key, result);
    return result;
  }
  const from = (bookLang && base(bookLang)) || (await detect(context || clean));
  let result = await inBrowser(clean, from, to, onProgress);
  if (!result) {
    try {
      result = await translateOnServer({ text: clean, from, to });
    } catch (err) {
      if (err.status === 503) return null;
      throw err;
    }
  }
  cache.set(key, result);
  return result;
}
