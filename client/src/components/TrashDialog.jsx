// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useState } from 'react';
import { forgetEbook, restoreEbook } from '#api/libraryApi.js';
import { message, t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';

// deleted books: return one, delete one forever, or all of them. "forever" asks once more on the same button
export default function TrashDialog({ books, onChanged, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sure, setSure] = useState(null); // the id of a book, or 'all'

  async function change(action) {
    setBusy(true);
    setSure(null);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(message(err.message));
    }
    await onChanged();
    setBusy(false);
  }

  async function empty() {
    for (const { id } of books) await forgetEbook(id);
  }

  return (
    <Dialog title={t('Trash')} onClose={() => !busy && onClose()}>
      {books.length > 0 && (
        <ul className="dictionaries trash-books">
          {books.map((book) => (
            <li key={book.id}>
              <span>{book.title} <small className="muted">{[book.author, t('{count} days left', { count: book.daysLeft })].filter(Boolean).join(' · ')}</small></span>
              {sure === book.id
                ? <button type="button" className="btn btn-danger btn-small" disabled={busy} onClick={() => change(() => forgetEbook(book.id))}>{t('Delete forever')}</button>
                : <>
                  <button type="button" className="btn btn-flat btn-small" aria-label={t('Return {title}', book)} disabled={busy} onClick={() => change(() => restoreEbook(book.id))}>{t('Return')}</button>
                  <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Delete {title} forever', book)} title={t('Delete forever')} disabled={busy} onClick={() => setSure(book.id)}><Icon name="trash" size={15} /></button>
                </>}
            </li>
          ))}
        </ul>
      )}
      {books.length === 0 && <p>{t('The trash is empty.')}</p>}
      <p className="muted">{t('A deleted book waits here for 30 days with its bookmarks, comments and thoughts, then it is deleted forever. Files in “.deleted” of your books folder always stay.')}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {books.length > 0 && (sure === 'all'
          ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => change(empty)}>{t('Delete all forever')}</button>
          : <button type="button" className="btn" disabled={busy} onClick={() => setSure('all')}>{t('Empty the trash')}</button>)}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onClose}>{t('Close')}</button>
      </div>
    </Dialog>
  );
}
