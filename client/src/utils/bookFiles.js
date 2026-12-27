// SPDX-License-Identifier: AGPL-3.0-or-later
// everything about book files that is not reading: formats, names, sizes
export const FORMATS = { epub: 'EPUB', pdf: 'PDF', djvu: 'DjVu', fb2: 'FB2', fbz: 'FB2', mobi: 'MOBI', cbz: 'CBZ', txt: 'TXT', md: 'Markdown', html: 'HTML' };
export const ACCEPT = '.epub,.pdf,.djvu,.djv,.fb2,.fb2.zip,.fbz,.zip,.mobi,.azw3,.azw,.cbz,.txt,.md,.markdown,.html,.htm,.xhtml';

const KNOWN_FILE = /\.(epub|pdf|djvu?|fb2|fb2\.zip|fbz|mobi|azw3?|cbz|txt|md|markdown|x?html?)$/i;
export const isBookFile = (name) => KNOWN_FILE.test(name);

// the engine looks at the name to tell a comic or a zipped fb2 from an epub, and a text from markdown
export const fileNameFor = (format) => `book.${format === 'fbz' ? 'fb2.zip' : format}`;

// "Tour_of_C++_(z-library.sk, 1lib.sk).pdf" -> "Tour of C++"
export function titleFromFile(name) {
  const title = name
    .replace(KNOWN_FILE, '')
    .replace(/\([^()]*(z-?lib|1lib)[^()]*\)|_?z[-_]library/gi, '')
    .replace(/^dokumen\.pub_|^_?media_books_/i, '')
    .replace(/_+/g, ' ')
    .replace(/(\w)\.(?=\w{2,})/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  return title || name;
}

// programs often write rubbish into the title: "untitled", "Microsoft Word - text.doc", "book.indd"
export const isRealTitle = (title) => title.length > 2 && !/^(untitled|microsoft word|title)\b|\.(docx?|pdf|indd|tex|dvi|qxd|p65|cbz|epub|djvu?|txt|md|html?)$|^[\d\s_-]+$/i.test(title);

export const formatSize = (bytes) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
