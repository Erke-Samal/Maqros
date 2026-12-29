// SPDX-License-Identifier: AGPL-3.0-or-later
// how a comic is read: { dir: 'ltr' | 'rtl', strip: true | false }. a series has one way for all its books, so the
// next volume opens like the last one. what the reader did not choose is not here, then the file says it
const seriesKey = ({ series }) => (series?.trim() ? `comic-series-${series.trim().toLowerCase()}` : null);
const bookKey = ({ id }) => `comic-book-${id}`;

function read(key) {
  try {
    const { dir, strip } = JSON.parse(localStorage.getItem(key)) ?? {};
    return { ...(['ltr', 'rtl'].includes(dir) && { dir }), ...(typeof strip === 'boolean' && { strip }) };
  } catch {
    return {};
  }
}

// the book can get its series later than its first page was read
export const loadComicMode = (ebook) => ({ ...read(bookKey(ebook)), ...(seriesKey(ebook) && read(seriesKey(ebook))) });

export function saveComicMode(ebook, change) {
  localStorage.setItem(seriesKey(ebook) ?? bookKey(ebook), JSON.stringify({ ...loadComicMode(ebook), ...change }));
}
