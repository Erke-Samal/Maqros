// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// covers and descriptions for many books at once. only empty places are filled, and only when the title and the author are the same
import { useEffect, useRef, useState } from 'react';
import { findDetails, foundAbout } from '#api/finderApi.js';
import { suggestDetails, uploadCover } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { shrinkCover } from '../reader/engine.js';
import { bestCover } from '../reader/foundCover.js';
import { SOURCES, aboutOf, coversOf, findEverywhere, genresOf, languageOf, sameOnly, yearOf } from '../utils/foundBooks.js';
import Dialog from './Dialog.jsx';

const PAUSE = 1000; // ms from one book to the next, more often is not polite
const LONGEST = 7000; // for one book, a site that thinks longer is left out
const REST = 60000; // for a site that has said that it is asked too often

const resting = new Map(); // source -> until when
async function askGently(source, title, author) {
  if (resting.get(source) > Date.now()) return [];
  try {
    return await findDetails(source, title, author);
  } catch (err) {
    if (err.status !== 429) throw err;
    resting.set(source, Date.now() + REST);
    return [];
  }
}

// true = something new is known about the book
async function fill(book) {
  const found = sameOnly(await findEverywhere(askGently, book.title, book.author, { most: LONGEST }), book);
  if (!found) return false;
  const about = await aboutOf(found, foundAbout);
  await suggestDetails(book.id, { language: languageOf(found), year: yearOf(found), publisher: null, about, genres: genresOf(found) });
  // a slow cover is not a reason to lose the description
  if (!book.hasCover) await bestCover(coversOf(found)).then(({ blob }) => shrinkCover(blob)).then((cover) => uploadCover(book.id, cover)).catch(() => {});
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
    let last = 0;
    for (const book of known) {
      if (stopped.current) break;
      setState({ status: 'loading', done, found, error: '' });
      try {
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, last + PAUSE - Date.now())));
        if (stopped.current) break;
        last = Date.now();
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
      <p>{t('The titles and the authors of the selected books go to {sites}. Only empty places are filled: your own titles, covers and descriptions stay.', { sites: Object.values(SOURCES).join(', ') })}</p>
      {known.length < books.length && <p className="muted">{t('Books without an author are skipped: {number}', { number: books.length - known.length })}</p>}
      {state.status === 'loading' && (
        <>
          <progress max={known.length} value={state.done} aria-label={t('Find covers and descriptions')} />
          <p className="muted" role="status">{t('{done} of {count}', { done: state.done + 1, count: known.length })}</p>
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
