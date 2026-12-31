// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a book that was put into the folder of the reader appears on the shelf by itself
import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadCover } from '#api/libraryApi.js';
import { addFile, canChooseFolder, getBooksFolder, getNewFiles, isNewFile, readNewFile } from '#api/folderApi.js';
import { MAX_MB } from '#api/platform.js';
import { t } from '../i18n/index.js';
import { inspectBook, whyNot } from './engine.js';

const LOOK_EVERY = 5000;
const refused = new Set(); // the message about a broken file is shown once, not every five seconds

async function addOne({ name, size }) {
  if (size > MAX_MB * 1024 * 1024) throw new Error(t('more than {size} MB', { size: MAX_MB }));
  if (!(await isNewFile(name))) return;
  const info = await inspectBook(await readNewFile({ name, size })).catch((err) => {
    throw whyNot(err);
  });
  const book = await addFile(name, info);
  if (info.cover) await uploadCover(book.id, info.cover).catch(() => {}); // the book is already added
}

// onAdd() after every book, onFail({ name, reason }), onFile({ name, number, total }) or onFile(null) at the end
export function useBooksFolder(events) {
  const [folder, setFolder] = useState(null);
  const latest = useRef(events);
  latest.current = events;

  const loadFolder = useCallback(async () => setFolder(await getBooksFolder().catch(() => null)), []);
  useEffect(() => {
    if (canChooseFolder) loadFolder();
  }, [loadFolder]);

  useEffect(() => {
    if (!folder) return undefined;
    let stopped = false;
    let timer;
    const look = async () => {
      try {
        const files = document.hidden ? [] : await getNewFiles();
        const fresh = files.filter((file) => !refused.has(`${file.name} ${file.size}`));
        for (const [i, file] of fresh.entries()) {
          if (stopped) return;
          latest.current.onFile({ name: file.name, number: i + 1, total: fresh.length });
          try {
            await addOne(file);
            if (!stopped) await latest.current.onAdd();
          } catch (err) {
            refused.add(`${file.name} ${file.size}`);
            if (!stopped) latest.current.onFail({ name: file.name, reason: err.message });
          }
        }
        if (fresh.length && !stopped) latest.current.onFile(null);
      } catch (err) {
        const key = `${folder} ${err.message}`;
        if (!stopped && !refused.has(key)) latest.current.onFail({ name: t('Books folder'), reason: err.message });
        refused.add(key);
      }
      if (!stopped) timer = setTimeout(look, LOOK_EVERY);
    };
    look();
    return () => {
      stopped = true;
      clearTimeout(timer);
      latest.current.onFile(null);
    };
  }, [folder]);

  return { folder, loadFolder };
}
