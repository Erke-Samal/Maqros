// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a quote with its source, for an essay or a paper: “…” (Author. Title. Publisher, 1937. P. 12)
import { t } from '../i18n/index.js';
import { pdfPlace } from '../reader/pageText.js';

const PAGED = ['pdf', 'djvu', 'cbz', 'cbr', 'cb7', 'cbt'];

export function quoteWithSource(note, book) {
  const page = PAGED.includes(book?.format) ? pdfPlace(note.position)?.page : undefined;
  const place = [book?.publisher, book?.year].filter(Boolean).join(', ');
  const parts = [book?.author, book?.title ?? note.bookTitle, place, page === undefined ? note.chapter : t('p. {page}', { page: page + 1 })];
  // "J. R. R. Tolkien." has its dot already
  const source = parts.filter(Boolean).map((part) => part.trim().replace(/\.$/, '')).join('. ');
  return `“${note.quote.trim()}” (${source})`;
}
