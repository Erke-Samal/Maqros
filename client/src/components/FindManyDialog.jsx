// SPDX-License-Identifier: AGPL-3.0-or-later
// covers and descriptions for many books at once. only empty places are filled, and only when the title and the author are the same
import { useEffect, useRef, useState } from 'react';
import { findDetails, foundAbout, foundCover } from '#api/finderApi.js';
import { suggestDetails, uploadCover } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { shrinkCover } from '../reader/engine.js';
import { isSameBook } from '../utils/sameBook.js';
import Dialog from './Dialog.jsx';

const PAUSE = 1000; // the site asks for one question in a second

// true = something new is known about the book
async function fill(book) {
  const found = (await findDetails(book.title, book.author)).find((one) => isSameBook(book, one));
  if (!found) return false;
  const about = await foundAbout(found.work).catch(() => null);
  await suggestDetails(book.id, { language: null, year: found.year, publisher: null, about, genres: found.genres });
  // a slow cover is not a reason to lose the description
  if (!book.hasCover && found.cover) await foundCover(found.cover).then(shrinkCover).then((cover) => uploadCover(book.id, cover)).catch(() => {});
  return true;
}

// onDone() = the shelf has to be read again
export default function FindManyDialog({ books, onDone, onClose }) {
  const [state, setState] = useState({ status: 'idle', done: 0, found: 0, error: '' });
  const stopped = useRef(false);
  useEffect(() => {
    stopped.current = false;
    return () => { stopped.current = true; };
  }, []);
  // without an author nobody can say that it is the same book
  const known = books.filter((book) => book.author);

  async function start() {
    let found = 0;
    let error = '';
    let done = 0;
    for (const book of known) {
      if (stopped.current) break;
      setState({ status: 'loading', done, found, error: '' });
      try {
        if (done) await new Promise((resolve) => setTimeout(resolve, PAUSE));
        if (await fill(book)) found += 1;
      } catch (err) {
        error = err.message; // no connection: the next books have none too
        break;
      }
      done += 1;
    }
    setState({ status: 'done', done, found, error });
    onDone();
  }

  const close = () => {
    stopped.current = true;
    onClose();
  };
  return (
    <Dialog title={t('Find covers and descriptions')} onClose={close}>
      <p>{t('The titles and the authors of the selected books go to openlibrary.org. Only empty places are filled: your own titles, covers and descriptions stay.')}</p>
      {known.length < books.length && <p className="muted">{t('Books without an author are skipped: {number}', { number: books.length - known.length })}</p>}
      {state.status === 'loading' && (
        <>
          <progress max={known.length} value={state.done} aria-label={t('Find covers and descriptions')} />
          <p className="muted" role="status">{t('{done} of {count}, a cover can take a minute', { done: state.done + 1, count: known.length })}</p>
        </>
      )}
      {state.status === 'done' && <p role="status">{t('Books found: {number}', { number: state.found })}</p>}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={close}>{state.status === 'loading' ? t('Stop') : state.status === 'done' ? t('Close') : t('Cancel')}</button>
        {state.status === 'idle' && <button type="button" className="btn btn-primary" disabled={!known.length} onClick={start}>{t('Find')}</button>}
      </div>
    </Dialog>
  );
}
