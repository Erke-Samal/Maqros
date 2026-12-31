// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// books that another program gave to this one: they are added to the library, and one book is opened at once
import { addOpened, openedCopy, readOpened } from '#api/folderApi.js';
import { uploadCover } from '#api/libraryApi.js';
import { MAX_MB } from '#api/platform.js';
import { message, t } from '../i18n/index.js';
import { inspectBook, whyNot } from '../reader/engine.js';
import { isBookFile } from './bookFiles.js';

// the core copies the file, the page only reads its title and cover
async function takeOne(file, toast) {
  if (!isBookFile(file.name)) throw new Error(t('this format is not supported'));
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(t('more than {size} MB', { size: MAX_MB }));
  const copy = await openedCopy(file.number);
  if (copy) return { id: copy, added: false };
  toast(t('Adding “{name}”…', { name: file.name }));
  const info = await inspectBook(await readOpened(file)).catch((err) => {
    throw whyNot(err);
  });
  const book = await addOpened(file.number, info);
  if (info.cover) await uploadCover(book.id, info.cover).catch(() => {}); // the book is already saved
  return { id: book.id, added: true };
}

async function takeAll(files, { toast, navigate }) {
  const [ids, failed] = [new Set(), []];
  let added = 0;
  for (const file of files) {
    try {
      const book = await takeOne(file, toast);
      ids.add(book.id);
      if (book.added) added += 1;
    } catch (err) {
      failed.push(`${file.name}: ${message(err.message)}`);
    }
  }
  if (added) window.dispatchEvent(new Event('maqros-sync')); // the open library shows them
  if (ids.size) navigate(ids.size === 1 ? `/read/${[...ids][0]}` : '/library');
  if (failed.length) toast(failed.join('. '));
  else if (added) toast(t('{count} books added', { count: added }), { icon: 'check' });
}

// the reader can open the next book while the first one is still being added
let last = Promise.resolve();
export function takeOpened(files, page) {
  last = last.then(() => takeAll(files, page));
  return last;
}
