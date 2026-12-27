// SPDX-License-Identifier: AGPL-3.0-or-later
// reads the text of new books in the background, one by one, so the search can find it
import { openBookFile } from '#api/bookFile.js';
import { booksToIndex, canSearchText, indexBook } from '#api/searchApi.js';
import { suggestSeries } from '#api/libraryApi.js';
import { seriesFromFile } from '../utils/shelves.js';
import { loadEngine } from './engine.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failed = new Set(); // these books are tried again after the next start
let running = null;
let again = false;
let page = null; // { getBooks, onLeft, onChange } of the library page that is open now

// nobody reads and nothing is on the way: only then a next page is taken
async function calm() {
  await sleep(0);
  while (window.location.pathname.startsWith('/read/') || document.querySelector('.uploading')) await sleep(500);
}

async function run() {
  await sleep(300); // first the shelf itself
  do {
    again = false;
    for (;;) {
      const ids = (await booksToIndex()).filter((id) => !failed.has(id));
      page.onLeft(ids.length);
      const ebook = page.getBooks().find((book) => ids.includes(book.id));
      if (!ebook) break;
      let book;
      try {
        await calm();
        const { openBook, readText } = await loadEngine();
        book = await openBook(await openBookFile(ebook));
        const series = seriesFromFile(book.metadata);
        if (series && await suggestSeries(ebook.id, series)) page.onChange();
        await indexBook(ebook.id, await readText(book, calm));
      } catch {
        failed.add(ebook.id);
      } finally {
        book?.destroy?.();
      }
    }
  } while (again);
}

// getBooks gives the newest list of the shelf, onLeft gets the number of books that wait,
// onChange is called when a file told its series
export function indexBooks(getBooks, onLeft, onChange) {
  if (!canSearchText) return;
  page = { getBooks, onLeft, onChange };
  again = true;
  running ??= run().catch(() => {}).finally(() => {
    running = null;
  });
}
