// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a quote with its source, for an essay or a paper: “…” (Author. Title. Publisher, 1937. P. 12)
import { t } from '../i18n/index.js';
import { pdfPlace } from '../reader/pageText.js';

const PAGED = ['pdf', 'djvu', 'cbz', 'cbr', 'cb7', 'cbt'];

// "Chapter II · page 45". the chapter of a pdf is its page already
export function placeName({ chapter, page }) {
  const isSame = page && chapter === t('Page {page}', { page });
  return [chapter, page && !isSame && t('page {page}', { page })].filter(Boolean).join(' · ');
}

// the page, and how much was read when the book has no pages of its own
export const partName = ({ page, percent }) => (page ? t('page {page}', { page }) : `${percent}%`);

// where "Back" leads: the chapter, and in the same chapter the page or how much was read
export function backName(before, here) {
  if (!before) return '';
  if (before.chapter && before.chapter !== here.chapter) return before.chapter;
  return partName(before);
}

export function quoteWithSource(note, book) {
  const index = PAGED.includes(book?.format) ? pdfPlace(note.position)?.page : undefined;
  const page = note.page ?? (index === undefined ? null : index + 1);
  const place = [book?.publisher, book?.year].filter(Boolean).join(', ');
  const parts = [book?.author, book?.title ?? note.bookTitle, place, page ? t('p. {page}', { page }) : note.chapter];
  // "J. R. R. Tolkien." has its dot already
  const source = parts.filter(Boolean).map((part) => part.trim().replace(/\.$/, '')).join('. ');
  return `“${note.quote.trim()}” (${source})`;
}
