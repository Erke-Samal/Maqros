// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// how a book of pictures is read: { dir: 'ltr' | 'rtl', strip: true | false, on: is a pdf a comic }. a series has one way for all its books, so the
// next volume opens like the last one. what the reader did not choose is not here, then the file says it
const seriesKey = ({ series }) => (series?.trim() ? `comic-series-${series.trim().toLowerCase()}` : null);
const bookKey = ({ id }) => `comic-book-${id}`;

function read(key) {
  try {
    const { dir, strip, on } = JSON.parse(localStorage.getItem(key)) ?? {};
    return { ...(['ltr', 'rtl'].includes(dir) && { dir }), ...(typeof strip === 'boolean' && { strip }), ...(typeof on === 'boolean' && { on }) };
  } catch {
    return {};
  }
}

// the book can get its series later than its first page was read
export const loadComicMode = (ebook) => ({ ...read(bookKey(ebook)), ...(seriesKey(ebook) && read(seriesKey(ebook))) });

export function saveComicMode(ebook, change) {
  localStorage.setItem(seriesKey(ebook) ?? bookKey(ebook), JSON.stringify({ ...loadComicMode(ebook), ...change }));
}

// what the pages of the file say, see public/comic-look.js. it is asked once, the reader must not wait for it long
const WAIT = 2000;

export async function comicLookOf(id, ask) {
  const key = `comic-look-${id}`;
  try {
    const known = JSON.parse(localStorage.getItem(key));
    if (typeof known?.drawn === 'boolean') return known;
  } catch {
    // it is asked again
  }
  const usual = { drawn: false, tall: false };
  const asked = Promise.resolve().then(ask).then((look) => {
    localStorage.setItem(key, JSON.stringify(look));
    return look;
  }).catch(() => usual);
  return Promise.race([asked, new Promise((resolve) => setTimeout(resolve, WAIT, usual))]);
}
