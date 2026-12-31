// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// looks for the book on several sites at once. the answer only fills the form, the reader saves it
import { useEffect, useRef, useState } from 'react';
import { findDetails, foundAbout } from '#api/finderApi.js';
import { t } from '../i18n/index.js';
import { bestCover, firstCover } from '../reader/foundCover.js';
import { SOURCES, aboutOf, coversOf, findEverywhere, firstRows, genresOf, languageOf, otherCovers, sourcesOf, surestFirst, yearOf } from '../utils/foundBooks.js';
import './find.css';

const MANY_COVERS = 16;
const MANY_ROWS = 10; // the volumes of a manga make a long list

// the small picture of the first good cover, it comes later than the text
function useSmallCover(ids, known) {
  const [cover, setCover] = useState({ url: '', lost: false });
  const names = ids.join(' ');
  useEffect(() => {
    let link;
    let old = false;
    if (names) {
      firstCover(names.split(' '), true, known).then(({ blob }) => {
        if (old) return;
        link = URL.createObjectURL(blob);
        setCover({ url: link, lost: false });
      }, () => !old && setCover({ url: '', lost: true }));
    }
    return () => {
      old = true;
      if (link) URL.revokeObjectURL(link);
    };
  }, [names, known]);
  return cover;
}

function FoundCover({ ids, known }) {
  const { url, lost } = useSmallCover(ids, known);
  return url ? <img src={url} alt="" /> : <span className={`found-empty${lost || !ids.length ? '' : ' coming'}`} />;
}

function CoverButton({ id, known, ...rest }) {
  const { url, lost } = useSmallCover([id], known);
  if (lost) return null;
  return <button type="button" disabled={!url} {...rest}>{url ? <img src={url} alt="" /> : <span className="found-empty coming" />}</button>;
}

// onFound({ title, author, year, language, genres, about, cover }), about and cover = promises, cover can be null
// onCover(the promise of another cover of the chosen book)
export default function FindBook({ title, author, onFound, onCover }) {
  const [state, setState] = useState({ status: 'idle' });
  const known = useRef(new Map()).current; // loaded covers
  const run = useRef(0);
  useEffect(() => () => { run.current = -1; }, []);

  async function find() {
    const mine = ++run.current;
    const isOld = () => mine !== run.current;
    setState({ status: 'loading' });
    try {
      await findEverywhere(findDetails, title, author, { onBooks: (books, waiting) => isOld() || setState((now) => ({ status: 'ready', all: now.all, books, waiting })) });
    } catch (err) {
      if (!isOld()) setState({ status: 'error', error: err.message });
    }
  }

  function choose(book) {
    run.current += 1; // the sites that still think are not needed
    const covers = coversOf(book);
    setState({ status: 'idle', covers: [...new Set([...covers, ...otherCovers(state.books, book)])].slice(0, MANY_COVERS), current: '' });
    const first = covers.length ? bestCover(covers, known) : null;
    const mine = run.current;
    first?.then(({ id }) => mine === run.current && setState((now) => ({ ...now, current: now.current || id })), () => {});
    onFound({
      title: book.title,
      author: book.author,
      year: yearOf(book),
      language: languageOf(book),
      genres: genresOf(book),
      about: aboutOf(book, foundAbout),
      cover: first?.then(({ blob }) => blob) ?? null,
    });
  }

  function pick(id) {
    setState((now) => ({ ...now, current: id }));
    onCover(bestCover([id], known).then(({ blob }) => blob));
  }

  const found = state.books ?? [];
  const rows = state.all ? surestFirst(found) : firstRows(found, MANY_ROWS);

  return (
    <div className="find-book">
      <button type="button" className="btn btn-small" disabled={!title.trim() || state.status === 'loading'} onClick={find}>
        {state.status === 'loading' ? t('Searching…') : t('Find the cover and the description')}
      </button>
      <small className="muted">{t('The title and the author go to {sites}', { sites: Object.values(SOURCES).join(', ') })}</small>
      {state.status === 'error' && <p className="error" role="alert">{state.error}</p>}
      {state.status === 'ready' && !state.books.length && !state.waiting.length && <p className="muted" role="status">{t('Nothing found. Try a shorter title or no author.')}</p>}
      {state.covers?.length > 1 && (
        <div className="cover-pages" role="group" aria-label={t('Covers of other editions')}>
          {state.covers.map((id, i) => (
            <CoverButton key={id} id={id} known={known} aria-label={t('Picture {number}', { number: i + 1 })} aria-pressed={state.current === id} onClick={() => pick(id)} />
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <ul className="found-books">
          {rows.map((book) => (
            <li key={book.id}>
              <button type="button" onClick={() => choose(book)}>
                <FoundCover ids={coversOf(book)} known={known} />
                <span>
                  {book.title}
                  <small>{[book.author, yearOf(book)].filter(Boolean).join(', ')}</small>
                  <small>{sourcesOf(book).join(' · ')}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {rows.length < found.length && (
        <button type="button" className="btn btn-small" onClick={() => setState((now) => ({ ...now, all: true }))}>{t('Show all')}</button>
      )}
      {state.waiting?.length > 0 && <small className="muted" role="status">{t('Still searching: {sites}', { sites: state.waiting.join(', ') })}</small>}
    </div>
  );
}
