// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// divides long words at the end of a line. browsers do it only for some languages, and WebKitGTK for none
// without extra packages. the rules are from TeX (Frank Liang), one file for a language in hyphen/

export const SOFT = '\u00AD'; // a "soft hyphen": you see it only when the word is divided there

const FILES = { en: 'en-us', de: 'de-1996', el: 'el-monoton', mn: 'mn-cyrl', nb: 'no', nn: 'no' };
const LANGUAGES = new Set(['be', 'bg', 'ca', 'da', 'de', 'el', 'en', 'en-gb', 'es', 'et', 'fi', 'fr', 'hr', 'it', 'ka', 'kk',
  'la', 'lt', 'mn', 'nb', 'nl', 'nn', 'no', 'pl', 'pt', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk']);
const AT_END = { en: 3, 'en-gb': 3, et: 3, pt: 3, sk: 3 }; // the fewest letters on the next line, for others 2
const AT_START = 2;

const RTL = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug', 'ckb', 'dv']);

const base = (lang) => lang.toLowerCase().split(/[-_]/)[0];

/* which language */

// letters or the most common words that only one language has
const LETTERS = [
  ['kk', /[қғұһ]/gi], ['uk', /[їєґ]/gi], ['be', /ў/gi], ['ru', /[ыэё]/gi], ['bg', /ъ/gi],
];
// signs that only one language or a few of them have, the first that fits. fa, ur = letters that Arabic doesn't have
const SIGNS = [
  ['ka', /\p{Script=Georgian}/gu], ['el', /\p{Script=Greek}/gu], ['he', /\p{Script=Hebrew}/gu], ['th', /\p{Script=Thai}/gu], ['ko', /\p{Script=Hangul}/gu],
];
const ARABIC = [['ur', /[ٹڈڑں]/g], ['fa', /[پچژگ]/g]];
const WORDS = {
  en: 'the and of to that was with his you for', de: 'der die und das ist nicht ein ich mit den', fr: 'les des est une dans que qui pas pour et',
  es: 'el los las una que por con del para y', it: 'il che di non per una sono della gli è', pt: 'não uma que os com para do da em ao',
  nl: 'het een van en niet dat zijn ik met op', pl: 'się nie na jest że do to z jak był', tr: 've bir bu için da de ne çok gibi daha',
  sv: 'och att det som en är inte jag på av', fi: 'ja on ei että hän oli se mutta kun niin',
};

// null = not sure
export function detectLanguage(text) {
  const count = (regex) => text.match(regex)?.length ?? 0;
  const cyrillic = count(/\p{Script=Cyrillic}/gu);
  const latin = count(/\p{Script=Latin}/gu);
  const least = Math.max(200, cyrillic, latin);
  const found = SIGNS.find(([, regex]) => count(regex) > least)?.[0];
  if (found) return found;
  const arabic = count(/\p{Script=Arabic}/gu);
  if (arabic > least) return ARABIC.find(([, regex]) => count(regex) > arabic / 100)?.[0] ?? 'ar';
  const kana = count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const han = count(/\p{Script=Han}/gu);
  if (han + kana > least) return kana > han / 10 ? 'ja' : 'zh';
  if (cyrillic + latin < 200) return null;
  if (cyrillic > latin) return LETTERS.find(([, regex]) => count(regex) > cyrillic / 100)?.[0] ?? null;

  const words = text.toLowerCase().match(/\p{L}+/gu);
  const scores = Object.entries(WORDS).map(([lang, common]) => {
    const list = new Set(common.split(' '));
    return [lang, words.filter((word) => list.has(word)).length / words.length];
  }).sort((a, b) => b[1] - a[1]);
  const [[lang, best], [, second]] = scores;
  return best > 0.08 && best > second * 1.4 ? lang : null;
}

// the tag in a file is often wrong ("en" in a russian book), so the text itself is asked first
export function bookLanguage(tag, text) {
  const found = detectLanguage(text);
  if (!found || (tag && base(tag) === found)) return tag || null;
  if (tag && isRtl(tag) && isRtl(found)) return tag; // one script, many languages
  return found;
}

export const isRtl = (lang) => RTL.has(base(lang));

/* dividing words */

export function readRules(tex) {
  const text = tex.replace(/%.*/g, '');
  const block = (name) => text.match(new RegExp(`\\\\${name}\\s*\\{([^}]*)\\}`))?.[1].trim().split(/\s+/).filter(Boolean) ?? [];
  const patterns = new Map(); // letters -> [weight before every letter ..., weight after the last]
  let longest = 0;
  for (const pattern of block('patterns')) {
    const letters = pattern.replace(/\d/g, '');
    const weights = new Array(letters.length + 1).fill(0);
    let at = 0;
    for (const sign of pattern) {
      if (sign >= '0' && sign <= '9') weights[at] = Number(sign);
      else at++;
    }
    patterns.set(letters, weights);
    longest = Math.max(longest, letters.length);
  }
  const words = new Map(block('hyphenation').map((word) => [word.replaceAll('-', ''), word.replaceAll('-', SOFT)]));
  return { patterns, longest, words };
}

// two mistakes of the kazakh rules: "зер-ттеу" must be "зерт-теу", "қазақ-с-тан" must be "қазақ-стан"
function fixKazakh(word, points) {
  let from = 0; // the start of this part of the word
  for (let i = 1; i < word.length; i++) {
    if (points[i + 1] % 2 === 0) continue;
    if (word[i] === word[i + 1]) [points[i + 1], points[i + 2]] = [0, 1];
    else if (/[аәеёиіоөуұүыэюя]/.test(word.slice(from, i))) from = i;
    else points[i + 1] = 0; // no vowel, so it's not a syllable
  }
}

export function makeHyphenator(tex, lang = '') {
  const { patterns, longest, words } = readRules(tex);
  const atEnd = AT_END[lang] ?? 2;
  const known = new Map();

  function divide(word) {
    const lower = word.toLowerCase();
    if (lower.length !== word.length || (word === word.toUpperCase() && word !== lower)) return word; // an abbreviation
    const exception = words.get(lower);
    const points = new Array(word.length + 3).fill(0);
    if (exception) {
      let at = 0;
      for (const sign of exception) {
        if (sign === SOFT) points[at + 1] = 1;
        else at++;
      }
    } else {
      const dotted = `.${lower}.`;
      for (let from = 0; from < dotted.length; from++) {
        for (let to = from + 1; to <= dotted.length && to - from <= longest; to++) {
          const weights = patterns.get(dotted.slice(from, to));
          if (weights) for (let i = 0; i < weights.length; i++) if (weights[i] > points[from + i]) points[from + i] = weights[i];
        }
      }
    }
    if (lang === 'kk') fixKazakh(lower, points);
    let result = '';
    for (let i = 0; i < word.length; i++) {
      if (i >= AT_START && word.length - i >= atEnd && points[i + 1] % 2) result += SOFT;
      result += word[i];
    }
    return result;
  }

  return (text) => text.replace(/[\p{L}\p{M}]{5,}/gu, (word) => {
    let divided = known.get(word);
    if (divided === undefined) known.set(word, divided = divide(word));
    return divided;
  });
}

const loaded = new Map();

// null = there are no rules for this language
export function loadHyphenator(tag) {
  if (!tag) return null;
  const full = tag.toLowerCase().replace('_', '-');
  const lang = LANGUAGES.has(full) ? full : base(full);
  if (!LANGUAGES.has(lang)) return null;
  if (!loaded.has(lang)) {
    const url = new URL(`./hyphen/${FILES[lang] ?? lang}.tex`, import.meta.url);
    const rules = fetch(url).then((response) => {
      if (!response.ok) throw new Error(`no ${url}`);
      return response.text();
    }).then((tex) => makeHyphenator(tex, lang));
    rules.catch(() => loaded.delete(lang));
    loaded.set(lang, rules);
  }
  return loaded.get(lang);
}

/* pages. a saved place counts letters, so it must not count the hyphens that were added here */

const divided = new WeakSet(); // text nodes with my hyphens. a node with hyphens of the book itself is left alone
const NOT_TEXT = 'pre, code, kbd, samp, tt, script, style, svg, math, textarea';

export function hyphenateDocument(doc, hyphenate, lang) {
  if (!doc.body) return;
  const other = [...doc.body.querySelectorAll('[lang]')].some((element) => base(element.lang) !== base(lang));
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => {
    if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
    if (node.matches(NOT_TEXT)) return NodeFilter.FILTER_REJECT;
    return other && node.lang && base(node.lang) !== base(lang) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
  });
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.data.length < 5 || node.data.includes(SOFT)) continue;
    const text = hyphenate(node.data);
    if (text === node.data) continue;
    node.data = text;
    divided.add(node);
  }
}

// how many letters of the book are before this place of the page
export function toBookOffset(node, offset) {
  if (!divided.has(node)) return offset;
  let letters = 0;
  for (let i = 0; i < offset; i++) if (node.data[i] !== SOFT) letters++;
  return letters;
}

// and back: the place of the page after so many letters of the book
export function toPageOffset(node, offset) {
  if (!divided.has(node)) return offset;
  let at = 0;
  for (let letters = 0; at < node.data.length; at++) {
    if (node.data[at] === SOFT) continue;
    if (letters === offset) break;
    letters++;
  }
  return at;
}
