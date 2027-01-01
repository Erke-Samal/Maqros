// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the window where recordings are added. found = the books that were chosen, null = a phone still takes the files out of another program
import { useEffect, useRef, useState } from 'react';
import { addAudio, audioCoverOf, cancelAudio, onAudioCopy } from '#api/audioApi.js';
import { uploadCover } from '#api/libraryApi.js';
import Dialog from '../components/Dialog.jsx';
import { message, t } from '../i18n/index.js';
import { shrinkCover } from '../reader/engine.js';
import { formatSize } from '../utils/bookFiles.js';
import { clock } from './timeline.js';

// the cover is taken first: on a phone the files are moved and not copied
async function addOne({ number, title, author }) {
  const cover = await audioCoverOf(number).then((picture) => picture && shrinkCover(picture)).catch(() => null);
  const book = await addAudio(number, { title: title.trim(), author: author.trim() || null });
  if (book && cover && !book.hasCover) await uploadCover(book.id, cover).catch(() => {}); // the book is already saved
  return book;
}

export default function AddAudio({ found, onAdded, onClose }) {
  const [rows, setRows] = useState([]);
  const [copied, setCopied] = useState(null); // { done, total } in bytes, null = nothing is copied now
  const stopped = useRef(false);
  const ready = useRef(0); // bytes of the books that are copied already
  const all = useRef(0);

  useEffect(() => {
    if (found) setRows(found.map((book) => ({ ...book, author: book.author ?? '', picked: !book.problem, error: book.problem ? message(book.problem) : '' })));
    setCopied(null);
  }, [found]);
  useEffect(() => onAudioCopy(({ done, total }) => setCopied({ done: ready.current + done, total: all.current || total })), []);

  const change = (number, news) => setRows((prev) => prev.map((row) => (row.number === number ? { ...row, ...news } : row)));
  const picked = rows.filter((row) => row.picked);

  async function add(e) {
    e.preventDefault();
    stopped.current = false;
    ready.current = 0;
    all.current = picked.reduce((sum, { size }) => sum + size, 0);
    setCopied({ done: 0, total: all.current });
    const books = [];
    let failed = 0;
    for (const row of picked) {
      if (stopped.current) break;
      try {
        const book = await addOne(row);
        if (!book) break; // it was stopped
        books.push(book);
        setRows((prev) => prev.filter(({ number }) => number !== row.number));
      } catch (err) {
        failed += 1;
        change(row.number, { error: message(err.message) });
      }
      ready.current += row.size;
    }
    setCopied(null);
    if (books.length) onAdded(books);
    if (!failed || stopped.current) onClose();
  }

  function cancel() {
    if (!copied) return onClose();
    stopped.current = true;
    cancelAudio().catch(() => {});
  }

  if (!found && !copied) return null; // the window of the system is open
  return (
    <Dialog title={rows.length > 1 ? t('Add audiobooks') : t('Add an audiobook')} onClose={cancel} className="add-audio">
      <form onSubmit={add}>
        <ul>
          {rows.map(({ number, title, author, files, seconds, size, picked: isPicked, problem, error }) => (
            <li key={number}>
              <input type="checkbox" checked={isPicked} disabled={Boolean(copied || problem)} aria-label={title} onChange={(e) => change(number, { picked: e.target.checked })} />
              <div>
                <label>{t('Title')}<input required={isPicked} maxLength={300} value={title} disabled={Boolean(copied || problem)} onChange={(e) => change(number, { title: e.target.value })} /></label>
                <label>{t('Author')}<input maxLength={300} value={author} disabled={Boolean(copied || problem)} onChange={(e) => change(number, { author: e.target.value })} /></label>
                <p className="muted">{[seconds > 0 && clock(seconds), formatSize(size), files > 1 && t('{count} files', { count: files })].filter(Boolean).join(' · ')}</p>
                {error && <p className="error" role="alert">{error}</p>}
              </div>
            </li>
          ))}
        </ul>
        {copied && (
          <p className="add-audio-copy" role="status">
            <progress max={copied.total} value={copied.done} aria-label={t('Copying')} />
            <span className="muted">{t('{done} of {total}', { done: formatSize(copied.done), total: formatSize(copied.total) })}</span>
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={cancel}>{t('Cancel')}</button>
          {found && <button type="submit" className="btn btn-primary" disabled={Boolean(copied) || !picked.length}>{t('Add to the library')}</button>}
        </div>
      </form>
    </Dialog>
  );
}
