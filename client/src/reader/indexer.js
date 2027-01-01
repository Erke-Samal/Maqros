// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// reads the text of new books in the background, one by one, so the search can find it
import { openBookFile } from '#api/bookFile.js';
import { booksToIndex, canSearchText, indexBook } from '#api/searchApi.js';
import { getRecognized } from '#api/recognizerApi.js';
import { booksToAsk, getCover, suggestDetails, suggestSeries, uploadCover } from '#api/libraryApi.js';
import { isAudio } from '../utils/audioBook.js';
import { detailsFromFile } from '../utils/categories.js';
import { betterCover } from '../utils/coverAgain.js';
import { seriesFromFile } from '../utils/shelves.js';
import { loadEngine } from './engine.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failed = new Set(); // these books are tried again after the next start
const COVERS = 'covers-seen-900'; // ids of books whose covers were looked at once, and for which width
const covered = new Set(savedIds());
let running = null;
let again = false;
let page = null; // { getBooks, onLeft, onChange } of the library page that is open now

function savedIds() {
  try {
    return JSON.parse(localStorage.getItem(COVERS)) ?? [];
  } catch {
    return [];
  }
}

// nobody reads and nothing is on the way: only then a next page is taken
async function calm() {
  await sleep(0);
  while (window.location.pathname.startsWith('/read/') || document.querySelector('.uploading')) await sleep(500);
}

// no cover, a small one of the time before or a contents page in its place: the file is asked again, one book at a time
async function takeCover(ebook) {
  let book;
  try {
    await calm();
    const jpeg = await betterCover(async () => {
      const { openBook } = await loadEngine();
      book = await openBook(await openBookFile(ebook));
      return book;
    }, ebook.hasCover ? () => getCover(ebook.id) : null);
    if (!jpeg) return;
    await uploadCover(ebook.id, jpeg);
    page.onChange();
  } catch {
    // the old cover stays
  } finally {
    book?.destroy?.();
    covered.add(ebook.id);
    localStorage.setItem(COVERS, JSON.stringify([...covered]));
  }
}

async function run() {
  await sleep(300); // first the shelf itself
  do {
    again = false;
    for (;;) {
      const [toIndex, toAsk] = (await Promise.all([booksToIndex(), booksToAsk()])).map((ids) => new Set(ids.filter((id) => !failed.has(id))));
      page.onLeft(toIndex.size);
      // what the files say about themselves is quick to read, so the categories of all books come first
      const books = page.getBooks();
      const ebook = books.find((book) => toAsk.has(book.id)) ?? books.find((book) => toIndex.has(book.id));
      if (!ebook) {
        const small = books.find((one) => !covered.has(one.id) && !isAudio(one));
        if (!small) break;
        await takeCover(small);
        continue;
      }
      let book;
      try {
        await calm();
        const { addWords, guessLanguage, openBook, readText } = await loadEngine();
        book = await openBook(await openBookFile(ebook));
        if (book.getPageText) addWords(book, await getRecognized(ebook.id));
        if (toAsk.has(ebook.id)) {
          const series = seriesFromFile(book.metadata);
          if (series) await suggestSeries(ebook.id, series);
          const language = await guessLanguage(book).catch(() => '');
          await suggestDetails(ebook.id, { ...detailsFromFile(book.metadata), ...(language && { language }) });
          page.onChange();
          continue;
        }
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
// onChange is called when a file told something about its book
export function indexBooks(getBooks, onLeft, onChange) {
  if (!canSearchText) return;
  page = { getBooks, onLeft, onChange };
  again = true;
  running ??= run().catch(() => {}).finally(() => {
    running = null;
  });
}
