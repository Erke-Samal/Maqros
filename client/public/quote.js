// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a quote on a page of a pdf. the page and the flowing text have different spaces, hyphens, ligatures and formulas,
// so only letters and numbers are compared

export const letters = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const PIECE = 24;

// [from, to] of the quote in the letters of a page, the nearest one to `near`. null = it is not there
export function findQuote(text, quote, near = 0) {
  const word = letters(quote);
  if (!word) return null;
  let best = -1;
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    if (best === -1 || Math.abs(at - near) < Math.abs(best - near)) best = at;
    else break; // the next ones are only further
  }
  if (best !== -1) return [best, best + word.length];
  // a formula in the middle can be a picture in one of the views, then the beginning and the end are enough
  if (word.length < PIECE * 2) return null;
  const from = text.indexOf(word.slice(0, PIECE));
  const end = from === -1 ? -1 : text.indexOf(word.slice(-PIECE), from + PIECE);
  return end === -1 || end - from > word.length * 2 ? null : [from, end + PIECE];
}
