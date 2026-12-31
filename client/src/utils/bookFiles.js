// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// everything about book files that is not reading: formats, names, sizes
import { categoryOfTitle } from './categories.js';

export const FORMATS = { epub: 'EPUB', pdf: 'PDF', djvu: 'DjVu', fb2: 'FB2', fbz: 'FB2', mobi: 'MOBI', cbz: 'CBZ', cbr: 'CBR', cb7: 'CB7', cbt: 'CBT', docx: 'DOCX', odt: 'ODT', rtf: 'RTF', chm: 'CHM', pdb: 'PDB', txt: 'TXT', md: 'Markdown', html: 'HTML' };
export const ACCEPT = '.epub,.pdf,.djvu,.djv,.fb2,.fb2.zip,.fbz,.zip,.mobi,.azw3,.azw,.cbz,.cbr,.cb7,.cbt,.docx,.odt,.rtf,.chm,.pdb,.txt,.md,.markdown,.html,.htm,.xhtml';

const KNOWN_FILE = /\.(epub|pdf|djvu?|fb2|fb2\.zip|fbz|mobi|azw3?|cb[zr7t]|docx|odt|rtf|chm|pdb|txt|md|markdown|x?html?)$/i;
export const isComic = (format) => /^cb[zr7t]$/.test(format);
export const isBookFile = (name) => KNOWN_FILE.test(name);

// the engine looks at the name to tell a comic or a zipped fb2 from an epub, and a text from markdown
export const fileNameFor = (format) => `book.${format === 'fbz' ? 'fb2.zip' : format}`;

// what the sites add to the names of their files and to the titles inside
const SITE = String.raw`(?:www\.)?[\p{L}\d-]+\.(?:com|net|org|info|ru|su|ua|kz|me|cc|io|club|online|site|xyz|sk|se|is|lol)`;
const TAGS = new RegExp(String.raw`[([{][^()[\]{}]*(?:z-?lib|1lib|libgen|pdfdrive|anna[’'s]*\s?archive|${SITE})[^()[\]{}]*[)\]}]|_?z[-_]?library|^(?:www\.)?${SITE}[\s_–—-]+|[\s_–—-]+${SITE}$|[\s_-]+(?:libgen|pdfdrive|anna[’'s]*\s?archive)$`, 'giu');
const NOBODY = /^(unknown( author)?|no author|author|anonymous|admin(istrator)?|user|owner|calibre|scanner|неизвест(ен|ный)( автор)?|автор неизвестен|без автора|белгісіз|н\/?д|none|null|n\/a|-+|\?+)$/iu;

const GUTENBERG = /^the project gutenberg e(?:book|text)(?: #\d+| of)?\s*[:,]?\s*(?=\S)/i;
export const cleanTitle = (title) => title.trim().replace(GUTENBERG, '').replace(TAGS, ' ').replace(/\s+/g, ' ').trim();
export function cleanAuthor(author) {
  const clean = cleanTitle(author);
  return NOBODY.test(clean) || new RegExp(`^${SITE}$`, 'iu').test(clean) ? '' : clean;
}

// "Tour_of_C++_(z-library.sk, 1lib.sk).pdf" -> "Tour of C++"
export function titleFromFile(name) {
  const title = name
    .replace(KNOWN_FILE, '')
    .replace(TAGS, ' ')
    .replace(/^dokumen\.pub_|^_?media_books_/i, '')
    .replace(/_+/g, ' ')
    .replace(/(\w)\.(?=\w{2,})/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  return title || name;
}

// programs often write rubbish into the title: "untitled", "Microsoft Word - text.doc", "book.indd"
export const isRealTitle = (title) => title.length > 2 && !/^(untitled|microsoft word|title)\b|\.(docx?|pdf|indd|tex|dvi|qxd|p65|cb[zr7t]|odt|rtf|chm|pdb|epub|djvu?|txt|md|html?)$|^[\d\s_-]+$/i.test(title);

export const formatSize = (bytes) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

// "Frank Herbert - Dune" -> { author, title }. only when the first part looks like a name of a person:
// two to four words with capital letters, without numbers, and it is not a subject, as in "Linear Algebra - Lectures"
// a big archive writes "Title -- Author -- Place, year -- Publisher -- a long number"
export function authorAndTitle(name) {
  const parts = name.split(/\s+--\s+/);
  if (parts.length >= 3) return { author: cleanAuthor(parts[1].replace(/;.*$/, '')), title: parts[0] };
  const [, first, rest] = name.match(/^(.+?)\s+[-–—]\s+(.+)$/) ?? [];
  const words = first?.replaceAll(',', '').split(/\s+/) ?? [];
  const isName = words.length >= 2 && words.length <= 4 && words.every((word) => /^\p{Lu}[\p{L}.'’-]*$/u.test(word)) && !categoryOfTitle(first);
  return isName ? { author: first, title: rest } : { author: '', title: name };
}
