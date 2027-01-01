// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a title on a drawn cover: how big its letters are, and where a long word may be divided
const LONG = 13; // letters, a longer word gets its syllables
const WIDTH = 74; // of the cover without its margins, in cqw like the sizes. see .cover-drawn in index.css
const HEIGHT = 80;
const LETTER = 0.6; // a usual bold letter is so wide
const LINE = 1.2;
const BIGGEST = 12.5;
const SMALLEST = 7;

const VOWELS = 'aeiouyаеёиоуыэюяіәөұү';
const LETTERS = new RegExp(`\\p{L}{${LONG},}`, 'gu');
// a vowel, and after it a consonant with its own vowel: "дос-то-при-ме-ча-тель-ность" without the harder places
const SYLLABLE = new RegExp(`(?<=\\p{L}[${VOWELS}])(?=[^${VOWELS}ьъй][${VOWELS}]\\p{L})`, 'giu');

export const softly = (text) => (text ?? '').replace(LETTERS, (word) => word.replace(SYLLABLE, '\u00ad'));

export function titleSize(title) {
  const text = title ?? '';
  const longest = Math.min(LONG - 1, Math.max(1, ...text.split(/\s+/).map((word) => word.length)));
  const byHeight = Math.sqrt((WIDTH * HEIGHT * 0.85) / (LINE * LETTER * Math.max(1, text.length)));
  return Math.floor(Math.max(SMALLEST, Math.min(BIGGEST, WIDTH / (LETTER * longest), byHeight)) * 10) / 10;
}

// for a canvas, which has no lines of its own. measure = how wide a text is
export function linesOf(text, measure, width, most) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && measure(`${line} ${word}`) <= width) {
      line += ` ${word}`;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    const parts = measure(word) <= width ? [word] : softly(word).split('\u00ad');
    parts.forEach((part, i) => {
      const hyphen = i < parts.length - 1 ? '-' : '';
      if (line && measure(line + part + hyphen) > width) {
        lines.push(`${line}-`);
        line = '';
      }
      line += part;
    });
  }
  if (line) lines.push(line);
  return lines.length > most ? [...lines.slice(0, most - 1), `${lines[most - 1]}…`] : lines;
}
