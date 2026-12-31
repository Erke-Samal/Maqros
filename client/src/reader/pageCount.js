// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// "12 of 340" in a book whose text flows. the engine knows only the pages of the open chapter, the others are measured by
// their size. what was open once is counted exactly and remembered, so the next page is always the next number
const KEPT = 30; // books
const STORE = 'page-counts';

const load = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE)) ?? [];
  } catch {
    return [];
  }
};

// look = everything that changes the number of pages: the letters, the margins, the window
export function createPageCount(id, sizes) {
  let look = '';
  let real = {}; // chapter -> its pages

  function save() {
    localStorage.setItem(STORE, JSON.stringify([{ id, look, real }, ...load().filter((one) => one.id !== id)].slice(0, KEPT)));
  }

  function starts() {
    let known = 0;
    let pages = 0;
    for (const [index, count] of Object.entries(real)) {
      if (sizes[index] < 2000) continue; // a title page says nothing about the others
      known += sizes[index];
      pages += count;
    }
    const perPage = pages ? known / pages : 1500;
    const all = [0];
    sizes.forEach((size, i) => all.push(all[i] + (real[i] ?? (size ? Math.max(1, Math.round(size / perPage)) : 0))));
    return all;
  }

  return {
    // part = where the page begins in its chapter, size = how much of the chapter one page is
    at(nowLook, index, part, size) {
      if (nowLook !== look) {
        const kept = load().find((one) => one.id === id && one.look === nowLook);
        look = nowLook;
        real = kept?.real ?? {};
      }
      const pages = size > 0 ? Math.max(1, Math.ceil(1 / size - 0.05)) : 1;
      if (sizes[index] && real[index] !== pages) {
        real[index] = pages;
        save();
      }
      const all = starts();
      // a scrolled chapter ends in the middle of its last page: when its end is on the screen, this is the last page
      const page = part + size > 0.999 ? pages : Math.min(pages, Math.floor(part / (size || 1) + 0.05) + 1);
      return { number: Math.min(all[index] + page, all.at(-1)), total: all.at(-1) };
    },
    // the way back: a number -> { index, part }
    find(number) {
      const all = starts();
      const wanted = Math.min(Math.max(1, number), all.at(-1)) - 1;
      const index = all.findIndex((start, i) => wanted >= start && wanted < all[i + 1]);
      return { index, part: (wanted - all[index] + 0.01) / (all[index + 1] - all[index]) };
    },
  };
}
