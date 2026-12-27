// SPDX-License-Identifier: AGPL-3.0-or-later
// the sentences of a chapter or of a page, in the order of reading. for reading aloud
import { withoutHyphens } from './context.js';

const BLOCKS = 'p, li, blockquote, dd, dt, td, th, h1, h2, h3, h4, h5, h6, figcaption, pre, div, section, article, aside, header, footer, body';
const SILENT = 'script, style, template, rt, rp, [hidden]';
const NOTE_MARK = /^[\s[(]*[\d*†‡]{1,4}[\])\s]*$/; // "[12]" after a word is a link to a footnote
const LONGEST = 500; // a page without dots is not one sentence
// "Mr. Smith", "J. Verne" and "в 1990 г. он" don't end after the dot
const SHORT = /(?:^|[\s(«"“])(?:Mr|Mrs|Ms|Dr|St|Prof|vs|\p{Lu}|г|гг|т|д|им|ул|стр|см|рис|др|проф)\.\s*$/u;

// parts = [{ text, node }] of one paragraph. gives [{ text, start: [node, offset], end }]
export function cutSentences(parts, lang) {
  const text = parts.map((part) => part.text).join('');
  const places = [];
  let sum = 0;
  for (const part of parts) {
    places.push({ from: sum, to: sum + part.text.length, node: part.node });
    sum += part.text.length;
  }
  const real = places.filter((place) => place.node);
  // the first letter belongs to the node where it begins, the last one to the node where it ends
  const startAt = (at) => {
    const { node, from } = real.find((place) => at < place.to);
    return [node, Math.max(0, at - from)];
  };
  const endAt = (at) => {
    const { node, from, to } = real.findLast((place) => place.from < at);
    return [node, Math.min(at, to) - from];
  };

  let segmenter;
  try {
    segmenter = new Intl.Segmenter(lang || undefined, { granularity: 'sentence' });
  } catch {
    segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' }); // a book can have any word as its language
  }
  const pieces = [];
  for (const { segment } of segmenter.segment(text.replace(/\s/g, ' '))) {
    if (pieces.length && SHORT.test(pieces.at(-1))) pieces[pieces.length - 1] += segment;
    else pieces.push(segment);
  }

  const sentences = [];
  let at = 0;
  for (const piece of pieces.flatMap((one) => (one.length > LONGEST ? one.match(new RegExp(`.{1,${LONGEST}}(?:\\s|$)|\\S+`, 'gu')) : [one]))) {
    const words = piece.trim();
    const from = at + piece.indexOf(words);
    at += piece.length;
    if (!/[\p{L}\p{N}]/u.test(words)) continue; // "* * *"
    sentences.push({ text: withoutHyphens(words).replace(/\s+/g, ' '), start: startAt(from), end: endAt(from + words.length) });
  }
  return sentences;
}

// a page of a pdf has no paragraphs, there a word can be divided at the end of a line
export function readSentences(doc, lang, fixed) {
  const root = (fixed && doc.querySelector('.textLayer')) || doc.body;
  if (!root) return [];
  const sentences = [];
  let parts = [];
  let block = null;
  const flush = () => {
    if (parts.some((part) => part.node)) {
      for (const sentence of cutSentences(parts, lang)) sentences.push(fixed ? { ...sentence, text: sentence.text.replace(/(\p{L})- (?=\p{Ll})/gu, '$1') } : sentence);
    }
    parts = [];
  };
  const walker = doc.createTreeWalker(root, 5 /* elements and text */);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === 1) {
      if (node.localName === 'br') parts.push({ text: ' ' });
      continue;
    }
    const parent = node.parentElement;
    if (!node.data || parent.closest(SILENT)) continue;
    if (NOTE_MARK.test(node.data) && parent.closest('sup, a') && parent.closest('sup, a').textContent.length < 7) continue;
    const box = fixed ? root : parent.closest(BLOCKS);
    if (box !== block) flush();
    block = box;
    parts.push({ text: node.data, node });
  }
  flush();
  return sentences;
}

const ALPHABETS = {
  Cyrillic: ['ru', 'kk', 'uk', 'be', 'bg', 'sr', 'mk', 'ky', 'tt', 'ba', 'tg', 'mn', 'uz'],
  Arabic: ['ar', 'fa', 'ur', 'ug', 'kk'],
  Hiragana: ['ja'],
  Hangul: ['ko'],
  Han: ['zh', 'ja'],
  Greek: ['el'],
  Hebrew: ['he', 'yi'],
  Georgian: ['ka'],
  Armenian: ['hy'],
  Devanagari: ['hi', 'mr', 'ne', 'sa'],
};
const LETTERS = Object.keys(ALPHABETS).map((name) => [name, new RegExp(`\\p{Script=${name}}`, 'gu')]);

// the language for the voice. many books have none or a wrong one, but the letters don't lie
export function languageOf(text, bookLang) {
  const lang = bookLang?.toLowerCase().split(/[-_]/)[0] ?? '';
  const count = text.match(/\p{L}/gu)?.length ?? 0;
  const half = count / 2;
  const name = LETTERS.find(([, letters]) => text.match(letters)?.length > half)?.[0];
  if (name) {
    if (ALPHABETS[name].includes(lang)) return lang;
    return name === 'Cyrillic' && /[әғқңөұү]/i.test(text) ? 'kk' : ALPHABETS[name][0];
  }
  const isCode = /^[a-z]{2,3}$/.test(lang);
  if (!count) return isCode ? lang : 'en';
  const other = Object.values(ALPHABETS).some((langs) => langs.includes(lang)) && !['uz', 'kk', 'sr'].includes(lang);
  return isCode && !other ? lang : 'en';
}
