// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// words that are written almost right: a slip of the finger, the keyboard of the other language, "Dostoevsky" for "Достоевский".
// it is asked only when nothing was found by the words as they are
export const plain = (text) => String(text ?? '').normalize('NFC').toLowerCase().replaceAll('ё', 'е');

// the same keys on the two keyboards
const LATIN = '`qwertyuiop[]asdfghjkl;\'zxcvbnm,.';
const CYRILLIC = 'ёйцукенгшщзхъфывапролджэячсмитьбю';
const pairs = (from, to) => new Map([...from].map((letter, i) => [letter, to[i]]));
const toCyrillic = pairs(LATIN, CYRILLIC);
const toLatin = pairs(CYRILLIC, LATIN);

// ghbdtn -> привет, рщиише -> hobbit. null = there is nothing to change
export function otherKeyboard(text) {
  const word = String(text ?? '').normalize('NFC').toLowerCase();
  const keys = /[а-яё]/.test(word) ? toLatin : /[a-z]/.test(word) ? toCyrillic : null;
  return keys && [...word].map((letter) => keys.get(letter) ?? letter).join('');
}

const SOUNDS = {
  а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ж: 'j', з: 'z', и: 'i', й: 'i', і: 'i', к: 'k', қ: 'k', л: 'l', м: 'm', н: 'n', ң: 'n',
  о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ұ: 'u', ү: 'u', ф: 'f', х: 'h', һ: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '',
  э: 'e', ю: 'iu', я: 'ia', є: 'e', ї: 'i', ґ: 'g', ў: 'u', ı: 'i', ø: 'o', ł: 'l', ß: 'ss', æ: 'e', œ: 'e',
};
// how a word is heard, in latin letters: Чехов, Chekhov and Čehov are one word
export function heard(word) {
  const latin = [...plain(word)].map((letter) => SOUNDS[letter] ?? letter).join('').normalize('NFKD').replace(/\p{M}/gu, '');
  return latin
    .replaceAll('shch', 'sh').replaceAll('zh', 'j').replaceAll('kh', 'h').replaceAll('ph', 'f').replaceAll('th', 't').replaceAll('ck', 'k').replaceAll('ts', 'c')
    .replaceAll('x', 'ks').replaceAll('w', 'v').replaceAll('q', 'k').replaceAll('y', 'i')
    .replace(/(.)\1+/g, '$1');
}

const mistakes = (length) => (length < 4 ? 0 : length < 8 ? 1 : 2);

// is `word` the beginning of `text`, with not more than `limit` slips? two letters in the wrong order are one slip
export function isNear(word, text, limit) {
  if (word.length > text.length + limit) return false;
  let older = [];
  let last = Array.from({ length: text.length + 1 }, (_, i) => i);
  for (let i = 1; i <= word.length; i += 1) {
    const row = [i];
    for (let k = 1; k <= text.length; k += 1) {
      const same = word[i - 1] === text[k - 1];
      row[k] = Math.min(last[k] + 1, row[k - 1] + 1, last[k - 1] + (same ? 0 : 1));
      if (i > 1 && k > 1 && word[i - 1] === text[k - 2] && word[i - 2] === text[k - 1]) row[k] = Math.min(row[k], older[k - 2] + 1);
    }
    if (Math.min(...row) > limit) return false;
    older = last;
    last = row;
  }
  return Math.min(...last) <= limit;
}

const split = (text) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// the check for one part of a query, "a phrase" is a part too
export function looksLike(query) {
  const other = otherKeyboard(query);
  const ways = [query, ...(other ? [other] : [])].map((way) => ({ whole: way, words: split(way).map(heard).filter(Boolean) })).filter(({ words }) => words.length);
  return (text) => {
    const whole = plain(text);
    if (ways.some((way) => whole.includes(way.whole))) return true;
    const known = split(text).map(heard);
    return ways.some(({ words }) => words.every((word) => known.some((one) => isNear(word, one, mistakes(word.length)))));
  };
}

// the list for a search field: all words, in any order. what is almost right comes only when there is nothing better
export function findIn(list, textOf, query) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const exact = list.filter((one) => {
    const text = plain(textOf(one));
    return words.every((word) => text.includes(word));
  });
  if (exact.length) return exact;
  const checks = words.map(looksLike);
  return list.filter((one) => checks.every((check) => check(textOf(one))));
}
