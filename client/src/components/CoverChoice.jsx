// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// another cover: a page or a picture of the book itself, a picture of the reader, or one drawn from the title
import { useEffect, useRef, useState } from 'react';
import { openBookFile } from '#api/bookFile.js';
import { t } from '../i18n/index.js';
import { coverChoices, drawCover } from '../reader/coverFinder.js';
import { loadEngine, shrinkCover } from '../reader/engine.js';
import Icon from './Icon.jsx';
import './find.css';

// onPick(jpeg)
export default function CoverChoice({ book, title, author, onPick }) {
  const [state, setState] = useState(null); // { status, found: [{ jpeg, url }] }
  const [error, setError] = useState('');
  const turn = useRef(0);
  const gone = useRef(false);
  const urls = useRef([]);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  async function look() {
    setState({ status: 'loading', found: [] });
    let opened;
    try {
      const { openBook } = await loadEngine();
      opened = await openBook(await openBookFile(book));
      for await (const picture of coverChoices(opened)) {
        const jpeg = await shrinkCover(picture);
        if (gone.current) break;
        const url = URL.createObjectURL(jpeg);
        urls.current.push(url);
        setState(({ found }) => ({ status: 'loading', found: [...found, { jpeg, url }] }));
      }
    } catch {
      // what was found before stays
    } finally {
      opened?.destroy?.();
    }
    if (!gone.current) setState(({ found }) => ({ status: 'ready', found }));
  }
  async function own(e) {
    const [file] = e.target.files;
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      onPick(await shrinkCover(file));
    } catch {
      setError(t('This picture can not be opened'));
    }
  }
  async function draw() {
    onPick(await drawCover(title, author, turn.current));
    turn.current += 1;
  }

  return (
    <div className="find-book cover-choice">
      <div className="cover-ways">
        <button type="button" className="btn btn-small" disabled={state?.status === 'loading'} onClick={look}><Icon name="books" size={16} /> {t('A cover from the book')}</button>
        <label className="btn btn-small"><Icon name="upload" size={16} /> {t('My picture')}<input type="file" accept="image/*" onChange={own} /></label>
        <button type="button" className="btn btn-small" disabled={!title.trim()} onClick={draw}><Icon name="pen" size={16} /> {t('Draw from the title')}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {state?.status === 'loading' && !state.found.length && <small className="muted" role="status">{t('Looking through the first pages…')}</small>}
      {state?.status === 'ready' && !state.found.length && <small className="muted" role="status">{t('There are no pictures at the beginning of this book')}</small>}
      {state?.found.length > 0 && (
        <div className="cover-pages" role="group" aria-label={t('A cover from the book')}>
          {state.found.map(({ jpeg, url }, i) => <button key={url} type="button" aria-label={t('Picture {number}', { number: i + 1 })} onClick={() => onPick(jpeg)}><img src={url} alt="" /></button>)}
        </div>
      )}
    </div>
  );
}
