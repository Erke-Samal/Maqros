// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what the page of a book shows, asked before the page is opened: when the finger is already on the link or the menu is open.
// the page is drawn whole then, in its first frame
import { getAbout, getEbooks, getNotes } from '#api/libraryApi.js';
import { getNoteReview, getReview } from '#api/reviewApi.js';
import { getStats } from '#api/statsApi.js';
import { getWords } from '#api/wordsApi.js';
import { isKept, keep } from './kept.js';
import { withoutTrash } from './noteTrash.js';

export function secondsOf(stats, ebookId) {
  const { seconds = 0, listened = 0 } = stats.books.find((one) => String(one.id) === String(ebookId)) ?? {};
  return seconds + listened;
}

export async function prepareBook(ebookId) {
  try {
    const [books, about, notes, stats] = await Promise.all([getEbooks(), getAbout(ebookId), getNotes(ebookId), getStats()]);
    keep('ebooks', books);
    keep('ebooks-status', 'ready');
    keep(`about ${ebookId}`, about ?? '');
    keep(`notes ${ebookId}`, withoutTrash(notes));
    keep(`seconds ${ebookId}`, secondsOf(stats, ebookId));
    keep(`drawn ${ebookId}`, true);
  } catch { /* the page asks again itself and tells about it */ }
}

// the other tabs, asked for once after the start. a page that was open before keeps what it has
export async function prepareTabs() {
  const ask = async (status, load) => {
    if (isKept(status)) return;
    try {
      const found = await load();
      if (!isKept(status)) Object.entries(found).forEach(([key, value]) => keep(key, value));
    } catch { /* the page asks again itself and tells about it */ }
  };
  await ask('notes-status', async () => ({ notes: withoutTrash(await getNotes()), 'notes-due': (await getNoteReview()).length, 'notes-status': 'ready' }));
  await ask('words-status', async () => ({ words: withoutTrash(await getWords()), 'words-due': (await getReview()).length, 'words-status': 'ready' }));
  await ask('stats', async () => ({ stats: await getStats() }));
}
