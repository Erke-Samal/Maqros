// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// most books are archives, and a file of 1 MB can become 10 GB when it is unpacked. here is what a book may be.
// the real books are far below: a big EPUB has some thousands of files, and pictures almost don't shrink
const MB = 1024 * 1024;

export const TOO_BIG = 'the book is damaged or too big';
export const MAX_FILES = 50_000;
export const MAX_FILE = 256 * MB; // one picture, sound or whole fb2
export const MAX_TEXT = 64 * MB; // one chapter, it becomes a page
export const MAX_FONT = 32 * MB;
export const SILENCE = 120_000; // ms, a decoder that says nothing for so long will not say anything
export const maxTotal = (packed) => 512 * MB + 10 * packed;

// the list of a zip. zip.js stops by itself when a file is bigger than the list says, so the list is enough
export async function openZip(file) {
  const { BlobReader, BlobWriter, TextWriter, ZipReader, configure } = await import('./foliate-js/vendor/zip.js');
  configure({ useWebWorkers: false });
  const entries = [];
  let left = maxTotal(file.size);
  for await (const entry of new ZipReader(new BlobReader(file)).getEntriesGenerator()) {
    left -= entry.uncompressedSize;
    if (left < 0 || entries.length === MAX_FILES) throw new Error(TOO_BIG);
    entries.push(entry);
  }
  const read = (entry, writer, most) => {
    if (entry.uncompressedSize > most) throw new Error(TOO_BIG);
    return entry.getData(writer);
  };
  return {
    entries,
    text: async (entry) => read(entry, new TextWriter(), MAX_TEXT),
    blob: async (entry, type) => read(entry, new BlobWriter(type), MAX_FILE),
  };
}
