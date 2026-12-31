// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// is this found book the one of the reader? nobody looks at the answers for many books, so a doubt means no
const words = (text) => (text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// what publishers add to a title and what does not make it another book. a real subtitle does: "Dune: Messiah"
const BRACKETS = /[([{][^()[\]{}]*[)\]}]/g;
const ADDED = /[:;,.—–-]\s*(a novel|roman|a romance|an invention|роман|повесть|рассказы?|сборник|illustrated|annotated|unabridged|с иллюстрациями)\s*$|^(the|an?)\s+/giu;
const plain = (title) => words((title ?? '').replace(BRACKETS, ' ').trim().replace(ADDED, ' ')).join(' ');

// how a name sounds without vowels, for "Әбдіжәміл Нұрпейісов" and "Абдижамил Нурпеисов", "Frank Herbert" and "Фрэнк Герберт".
// the same letters are in finder.rs
const SOUNDS = { k: 'гғкқхһghkcqx', s: 'сшщsж', z: 'зz', t: 'тt', d: 'дd', p: 'пp', b: 'бb', f: 'фf', l: 'лl', m: 'мm', n: 'нңn', r: 'рr' };
const soundOf = new Map(Object.entries(SOUNDS).flatMap(([sound, letters]) => [...letters].map((letter) => [letter, sound])));
const sounds = (word) => [...word.replace(/([cpst])h/g, '$1')].map((letter) => soundOf.get(letter) ?? '').join('').replace(/(.)\1+/g, '$1');

export const nameWords = (name) => words(name).toSorted().join(' ');
export const isSameTitle = (one, other) => plain(one.title) !== '' && plain(one.title) === plain(other.title);

// "Wells, H. G." and "Herbert George Wells" have one long word in common
export function isSameBook(book, found) {
  if (!isSameTitle(book, found)) return false;
  const names = words(found.author).filter((word) => word.length > 2);
  if (words(book.author).some((word) => names.includes(word))) return true;
  const heard = names.map(sounds).filter((name) => name.length > 2); // two letters are common to too many names
  return words(book.author).some((word) => heard.includes(sounds(word)));
}
