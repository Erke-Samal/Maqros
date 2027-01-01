// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the English text is the key, so the code stays readable and a missing translation is simply English
export const LANGUAGES = { en: 'English', kk: 'Қазақша', ru: 'Русский' };
const LOCALES = { en: 'en-GB', kk: 'kk', ru: 'ru' }; // en-GB: 27 Dec 2026
const TEXTS = {
  en: {
    '{count} books added': { one: 'Added to your library', other: '{count} books added' },
    '{count} books are still being prepared for the search.': { one: 'One book is still being prepared for the search.', other: '{count} books are still being prepared for the search.' },
    '{count} results': { one: '{count} result', other: '{count} results' },
    '{count} books with all their bookmarks, comments and thoughts will be deleted.': { one: 'One book with all its bookmarks, comments and thoughts will be deleted.', other: '{count} books with all their bookmarks, comments and thoughts will be deleted.' },
    'Recognize the other {count} pages': { one: 'Recognize the last page', other: 'Recognize the other {count} pages' },
    '{count} words': { one: '{count} word', other: '{count} words' },
    '{count} days left': { one: 'the last day', other: '{count} days left' },
    '{count} books go to the trash with their bookmarks, comments and thoughts.': { one: 'One book goes to the trash with its bookmarks, comments and thoughts.', other: '{count} books go to the trash with their bookmarks, comments and thoughts.' },
    'After {count} days it is deleted forever.': { one: 'After one day it is deleted forever.', other: 'After {count} days it is deleted forever.' },
    '{count} days': { one: 'one day', other: '{count} days' },
    'What is in the trash for longer than {count} days is deleted forever now.': { one: 'What is in the trash for longer than one day is deleted forever now.', other: 'What is in the trash for longer than {count} days is deleted forever now.' },
    'The backup is saved, but {count} books had no file.': { one: 'The backup is saved, but one book had no file.', other: 'The backup is saved, but {count} books had no file.' },
    '{count} books have no file here. Add the same file again, and the book opens with all its notes.': { one: 'One book has no file here. Add the same file again, and the book opens with all its notes.', other: '{count} books have no file here. Add the same file again, and the book opens with all its notes.' },
  },
};
const FILES = { kk: () => import('./kk.js'), ru: () => import('./ru.js') };

export let language = 'en';
let plural;

// what the reader picked, otherwise the first language of the system that is here
export function getLanguage() {
  const wanted = [localStorage.getItem('language'), ...navigator.languages.map((name) => name.toLowerCase().split('-')[0])];
  return wanted.find((code) => LANGUAGES[code]) ?? 'en';
}

// only the language of the reader is loaded. call it before setTexts
export async function loadTexts(code) {
  if (!TEXTS[code]) TEXTS[code] = (await FILES[code]()).default;
}

export function setTexts(code) {
  language = code;
  plural = new Intl.PluralRules(code);
}

export const locale = () => LOCALES[language];

// t('{count} words', { count: 5 }). a text with a count has several forms: 1 слово, 2 слова, 5 слов
export function t(text, values = {}) {
  let found = TEXTS[language][text] ?? text;
  if (typeof found === 'object') found = found[plural.select(values.count)] ?? found.other;
  return found.replace(/\{(\w+)\}/g, (all, name) => (name === 'count' && typeof values.count === 'number' ? values.count.toLocaleString(locale()) : values[name] ?? all));
}

// messages of the core and of the server are finished English sentences: "there is no such folder: /books"
export function message(text) {
  if (TEXTS[language][text]) return t(text);
  for (const key of Object.keys(TEXTS[language])) {
    const [start, end, more] = key.split(/\{\w+\}/);
    if (end === undefined || more !== undefined || start.length + end.length < 10) continue;
    if (text.length > start.length + end.length && text.startsWith(start) && text.endsWith(end)) {
      return t(key, { [key.match(/\{(\w+)\}/)[1]]: text.slice(start.length, text.length - end.length) });
    }
  }
  return text;
}
