// SPDX-License-Identifier: AGPL-3.0-or-later
// looks for the book in Open Library. the answer only fills the form, the reader saves it
import { useCallback, useEffect, useRef, useState } from 'react';
import { findDetails, foundAbout, foundCover, foundCovers } from '#api/finderApi.js';
import { t } from '../i18n/index.js';
import './find.css';

const SLOW = 6000; // ms, the archive with the covers often thinks for a minute or does not answer

// one found cover, it comes later than the text
function FoundCover({ number, covers, onSlow }) {
  const [url, setUrl] = useState('');
  const [lost, setLost] = useState(false);
  useEffect(() => {
    let link;
    let old = false;
    const timer = setTimeout(onSlow, SLOW);
    covers(number).then((blob) => {
      clearTimeout(timer);
      if (old) return;
      link = URL.createObjectURL(blob);
      setUrl(link);
    }, () => {
      if (old) return;
      setLost(true);
      onSlow();
    });
    return () => {
      old = true;
      clearTimeout(timer);
      if (link) URL.revokeObjectURL(link);
    };
  }, [number, covers, onSlow]);
  return url ? <img src={url} alt="" /> : <span className={`found-empty${lost ? '' : ' coming'}`} />;
}

// onFound({ title, author, year, genres, about, cover }), cover = a promise of a picture or null
// onCover(the promise of another cover of the chosen book)
export default function FindBook({ title, author, onFound, onCover }) {
  const [state, setState] = useState({ status: 'idle' });
  const [slow, setSlow] = useState(false);
  const onSlow = useCallback(() => setSlow(true), []);
  const asked = useRef(new Map()); // number -> promise, a chosen cover is not loaded again
  const covers = useRef((number) => {
    if (!asked.current.has(number)) asked.current.set(number, foundCover(number));
    return asked.current.get(number);
  }).current;

  async function find() {
    setState({ status: 'loading' });
    setSlow(false);
    try {
      setState({ status: 'ready', found: await findDetails(title, author) });
    } catch (err) {
      setState({ status: 'error', error: err.message });
    }
  }

  const chosen = useRef('');
  function choose(book) {
    setState({ status: 'idle' });
    chosen.current = book.work;
    foundCovers(book.work).then((numbers) => {
      const others = numbers.filter((number) => number !== book.cover);
      if (others.length && chosen.current === book.work) setState((now) => (now.status === 'idle' ? { status: 'idle', others } : now));
    }, () => {}); // the first cover is enough
    onFound({ ...book, about: foundAbout(book.work).catch(() => null), cover: book.cover ? covers(book.cover) : null });
  }

  return (
    <div className="find-book">
      <button type="button" className="btn btn-small" disabled={!title.trim() || state.status === 'loading'} onClick={find}>
        {state.status === 'loading' ? t('Searching…') : t('Find the cover and the description')}
      </button>
      <small className="muted">{t('The title and the author go to openlibrary.org')}</small>
      {state.status === 'error' && <p className="error" role="alert">{state.error}</p>}
      {state.status === 'ready' && !state.found.length && <p className="muted" role="status">{t('Nothing found. Try a shorter title or no author.')}</p>}
      {state.found?.length > 0 && slow && <small className="muted" role="status">{t('The site with the covers answers slowly now. A book can be chosen without its cover.')}</small>}
      {state.others && (
        <div className="cover-pages" role="group" aria-label={t('Covers of other editions')}>
          {state.others.map((number, i) => (
            <button key={number} type="button" aria-label={t('Picture {number}', { number: i + 1 })} onClick={() => onCover(covers(number))}>
              <FoundCover number={number} covers={covers} onSlow={onSlow} />
            </button>
          ))}
        </div>
      )}
      {state.found?.length > 0 && (
        <ul className="found-books">
          {state.found.map((book) => (
            <li key={book.work}>
              <button type="button" onClick={() => choose(book)}>
                {book.cover ? <FoundCover number={book.cover} covers={covers} onSlow={onSlow} /> : <span className="found-empty" />}
                <span>{book.title}<small>{[book.author, book.year].filter(Boolean).join(', ')}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
