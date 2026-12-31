// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the order of titles. Chromium doesn't know where the Kazakh letters stand, WebKit does, so the order is written here
const LETTERS = ['а', 'ә', 'б', 'в', 'г', 'ґ', 'ғ', 'д', 'её', 'є', 'ж', 'з', 'и', 'й', 'к', 'қ', 'л', 'м', 'н', 'ң', 'о', 'ө', 'п', 'р',
  'с', 'т', 'у', 'ў', 'ұ', 'ү', 'ф', 'х', 'һ', 'ц', 'ч', 'ш', 'щ', 'ъ', 'ы', 'і', 'ї', 'ь', 'э', 'ю', 'я'];
// signs without a meaning of their own are compared by their number, after all the usual letters
const SIGNS = new Map(LETTERS.flatMap((same, i) => [...same].map((letter) => [letter, String.fromCharCode(0xE000 + i)])));
const collator = new Intl.Collator(undefined, { numeric: true }); // "Том 2" is before "Том 10"
const keys = new Map();

function keyOf(title) {
  let key = keys.get(title);
  if (key === undefined) {
    key = title.normalize('NFC').toLowerCase().replace(/[\u0400-\u04FF]/g, (letter) => SIGNS.get(letter) ?? letter);
    keys.set(title, key);
  }
  return key;
}

export const compareTitles = (a, b) => collator.compare(keyOf(a), keyOf(b)) || collator.compare(a, b);
