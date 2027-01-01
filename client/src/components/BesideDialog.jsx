// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useMemo, useState } from 'react';
import { getEbooks } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { isAudio } from '../utils/audioBook.js';
import { findIn } from '../utils/spelling.js';
import Dialog from './Dialog.jsx';

const SHOWN = 50;

// which book to open on the other half of the window. books that I am reading come first
export default function BesideDialog({ onPick, onClose }) {
  const [books, setBooks] = useState([]);
  const [error, setError] = useState('');
  const [text, setText] = useState('');

  useEffect(() => {
    getEbooks().then(setBooks).catch((err) => setError(err.message));
  }, []);

  const found = useMemo(() => {
    return findIn(books.filter((book) => !isAudio(book)), (book) => `${book.title} ${book.author ?? ''}`, text)
      .sort((a, b) => (b.progress > 0) - (a.progress > 0))
      .slice(0, SHOWN);
  }, [books, text]);

  return (
    <Dialog title={t('Another book beside')} onClose={onClose}>
      <input type="search" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Title or author')} aria-label={t('Title or author')} />
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="pick-book">
        {found.map((book) => (
          <li key={book.id}>
            <button type="button" onClick={() => onPick(book.id)}>{book.title}<small>{book.author}</small></button>
          </li>
        ))}
      </ul>
      <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button></div>
    </Dialog>
  );
}
