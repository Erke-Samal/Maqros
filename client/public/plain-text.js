// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a .txt file knows nothing about itself: which alphabet, where a paragraph ends, what is a chapter. here it is guessed

// ---------- letters ----------

const count = (text, what) => text.match(what)?.length ?? 0;

// how much a text looks like Russian. in a wrong table small letters turn into big ones or into rare signs
const looksRussian = (text) => count(text, /[оеаинтсрвлкмдпуяыьз]/g) - count(text, /[^\p{L}\p{N}\p{P}\p{Z}\s]/gu);

// tag = the encoding that the file itself names, <meta charset>
export function decode(bytes, tag) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const utf8 = new TextDecoder().decode(bytes);
  const other = count(utf8, /[^\p{ASCII}]/gu);
  if (count(utf8, /\uFFFD/g) <= other / 100) return utf8; // one broken letter is not another encoding
  if (tag) {
    try {
      return new TextDecoder(tag).decode(bytes);
    } catch {
      // there is no such encoding
    }
  }
  const part = bytes.subarray(0, 200_000);
  const high = part.reduce((sum, byte) => sum + (byte > 127), 0);
  const low = part.reduce((sum, byte) => sum + ((byte > 64 && byte < 91) || (byte > 96 && byte < 123)), 0);
  if (high < low / 3) return new TextDecoder('windows-1252').decode(bytes); // a few é and ü between Latin letters
  const [best] = ['windows-1251', 'koi8-r', 'ibm866']
    .map((name) => ({ name, points: looksRussian(new TextDecoder(name).decode(part)) }))
    .sort((a, b) => b.points - a.points);
  return new TextDecoder(best.name).decode(bytes);
}

// ---------- chapters ----------

const NAMES = 'chapter|part|book|volume|act|letter|глава|часть|книга|том|раздел|письмо|действие|бөлім|тарау|бап|кітап';
const NUMBERS = [
  '\\d+', '[ivxlc]+', 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty(?:-\\p{L}+)?|thirty',
  'the \\p{L}+', 'first|second|third|last',
  '(?:перв|втор|трет|четв[её]рт|пят|шест|седьм|восьм|девят|десят|(?:один|две|три|четыр|пят|шест|сем|восем|девят)надцат|двадцат|последн)\\p{L}*',
  '(?:бір|екі|үш|төрт|бес|алты|жеті|сегіз|тоғыз|он)\\p{L}*',
].join('|');
const NAMED = new RegExp(`^(?:(${NAMES})\\s+(?:№\\s*)?(?:${NUMBERS})|(?:\\d+|[ivxlc]+|(?:бір|екі|үш|төрт|бес|алты|жет|сегіз|тоғыз|он)\\p{L}*)\\s*[-–.]?\\s*(${NAMES}))(?!\\p{L})`, 'iu');
const ALONE = /^(?:prologue|epilogue|introduction|preface|foreword|afterword|conclusion|appendix|contents|пролог|эпилог|предисловие|введение|вступление|заключение|послесловие|приложение|содержание|оглавление|алғы ?сөз|кіріспе|қорытынды|соңғы сөз|мазмұны)[.:]?$/iu;
const ROMAN = /^(?=[IVXLC])(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})\.?$/;
const BIG = /^(part|book|volume|act|часть|книга|том|действие|кітап)$/i;

// 1, 2 or 0 = it is not a title
export function titleLevel(text) {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line || line.length > 90 || /[,;]$/.test(line)) return 0;
  const named = line.match(NAMED);
  if (named) {
    const rest = line.slice(named[0].length).trim();
    // "Chapter 5 was the longest one" is a sentence
    if (/^\p{Ll}/u.test(rest)) return 0;
    return BIG.test(named[1] ?? named[2]) ? 1 : 2;
  }
  return ALONE.test(line) || ROMAN.test(line) ? 2 : 0;
}

// ---------- paragraphs ----------

const indentOf = (line) => line.match(/^\s*/)[0].replace(/\t/g, '    ').length;
const byLength = (lines) => lines.map((line) => line.trim().length).sort((a, b) => a - b);

// lines of one paragraph -> text. a line ends either because there was no more place, or because the author wanted it
function joinLines(lines, width) {
  const words = lines.map((line) => line.trim());
  const breaks = words.slice(1).map((next, i) => words[i].length + 1 + next.split(/\s/, 1)[0].length < width - 6);
  if (words.length > 1 && breaks.filter(Boolean).length > breaks.length / 2) return words.join('\n'); // a poem or a list
  return words.reduce((text, line) => text + (/[\p{L}-]-$|—$/u.test(text) ? '' : ' ') + line);
}

// [{ level, text }], level 0 = a paragraph. a new line inside a text is a real one
export function paragraphs(text) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?|\u2028|\u0085/g, '\n').replace(/\f/g, '\n\n').split('\n').map((line) => line.trimEnd());
  const full = lines.filter(Boolean);
  const lengths = byLength(full);
  const width = lengths[Math.floor(lengths.length * 0.9)] ?? 0;
  const long = lengths.filter((length) => length > 120).length;
  let parts = [];
  if (long > full.length / 20) {
    parts = full.map((line) => line.trim()); // one line is one paragraph
  } else {
    let part = [];
    const end = () => {
      const text = part.length && joinLines(part, width);
      if (part.length > 60 && text.includes('\n')) parts.push(...text.split('\n')); // a whole file of short lines
      else if (text) parts.push(text);
      part = [];
    };
    const indented = full.filter((line) => indentOf(line) > 1).length;
    // the first line of a paragraph begins further, when there are no empty lines between them
    const marks = indented > lines.length - full.length && indented < full.length * 0.6;
    let before = 0;
    for (const line of lines) {
      const indent = indentOf(line);
      if (!line || (marks && indent > 1 && before < 2)) end();
      if (line) part.push(line);
      before = line ? indent : 0;
    }
    end();
  }
  const blocks = parts.map((part) => ({ level: titleLevel(part), text: part }));
  // many titles one after another are the contents, not chapters
  let from = 0;
  for (let i = 0; i <= blocks.length; i++) {
    if (blocks[i]?.level) continue;
    if (i - from > 3) for (const block of blocks.slice(from, i - 1)) block.level = 0;
    from = i + 1;
  }
  return blocks;
}

// Project Gutenberg writes the title and the author at the beginning
export function gutenbergInfo(text) {
  const start = text.slice(0, 5000);
  if (!/project gutenberg/i.test(start)) return {};
  const field = (name) => start.match(new RegExp(`^${name}: *(\\S.*(?:\\r?\\n {2,}\\S.*)*)`, 'm'))?.[1].replace(/\s+/g, ' ').trim();
  return { title: field('Title'), author: field('Author') };
}

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function textToHtml(text) {
  return paragraphs(text).map(({ level, text: words }) => {
    const tag = level ? `h${level}` : 'p';
    return `<${tag}>${escape(words).replace(/\n/g, '<br>')}</${tag}>`;
  }).join('\n');
}

// the lines between two --- at the beginning of a markdown file: { title, author, text }
export function frontMatter(text) {
  const [all, fields] = text.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/) ?? [];
  if (all === undefined || !/^[\p{L}_-]+:/mu.test(fields)) return { text };
  const field = (name) => fields.match(new RegExp(`^${name}: *(\\S.*)$`, 'mi'))?.[1].trim().replace(/^(["'])(.*)\1$/, '$2');
  return { title: field('title'), author: field('author'), text: text.slice(all.length) };
}
