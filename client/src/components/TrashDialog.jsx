// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useState } from 'react';
import { emptyTrash, forgetEbook, forgetThing, restoreEbook, restoreThing } from '#api/libraryApi.js';
import { useApp } from '../context/AppContext.js';
import { message, t } from '../i18n/index.js';
import { cameBack, finishAllTrash } from '../utils/noteTrash.js';
import { howLong, loadTrash } from '../utils/trash.js';
import Dialog from './Dialog.jsx';
import Glide, { orderOf } from './Glide.jsx';
import Icon from './Icon.jsx';

const ICONS = { book: 'books', note: 'note', word: 'translate', draft: 'quill' };
const nameOf = ({ kind, text, hasPicture }) => text || (kind === 'draft' ? t('Without a title') : hasPicture ? t('Picture') : t('Note'));

// what was deleted: return one thing, delete one forever, or all. "forever" asks once more on the same button
export default function TrashDialog({ onClose }) {
  const { hideToast } = useApp();
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sure, setSure] = useState(null); // the id of a thing, or 'all'

  const load = useCallback(async () => {
    try {
      await finishAllTrash(); // what was deleted a second ago is here too
      hideToast(); // too late for its "Undo"
      setItems(await loadTrash());
    } catch (err) {
      setError(message(err.message));
    }
  }, [hideToast]);
  useEffect(() => { load(); }, [load]);

  async function change(action, id) {
    setBusy(true);
    setSure(null);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(message(err.message));
    }
    await load();
    cameBack(id); // the page behind the window shows it again
    setBusy(false);
  }

  const giveBack = ({ kind, id }) => change(() => (kind === 'book' ? restoreEbook(id) : restoreThing(kind, id)), id);
  const forget = ({ kind, id }) => change(() => (kind === 'book' ? forgetEbook(id) : forgetThing(kind, id)));

  return (
    <Dialog title={t('Trash')} onClose={() => !busy && onClose()}>
      {items?.length > 0 && (
        <Glide order={orderOf(items)} className="trash-items">
          {items.map((item) => {
            const title = nameOf(item);
            const key = `${item.kind} ${item.id}`;
            return (
              <li key={key}>
                <Icon name={ICONS[item.kind]} size={18} />
                <span>
                  <b dir="auto">{title}</b>
                  <small className="muted">{[item.book, item.daysLeft && t('{count} days left', { count: item.daysLeft })].filter(Boolean).join(' · ')}</small>
                </span>
                {sure === key
                  ? <button type="button" className="btn btn-danger btn-small" disabled={busy} onClick={() => forget(item)}>{t('Delete forever')}</button>
                  : <>
                    <button type="button" className="btn btn-flat btn-small" aria-label={t('Return {title}', { title })} disabled={busy} onClick={() => giveBack(item)}>{t('Return')}</button>
                    <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Delete {title} forever', { title })} title={t('Delete forever')} disabled={busy} onClick={() => setSure(key)}><Icon name="trash" size={15} /></button>
                  </>}
              </li>
            );
          })}
        </Glide>
      )}
      {items?.length === 0 && <p>{t('The trash is empty.')}</p>}
      <p className="muted">{t('Deleted books, notes, words and texts wait here.')} {howLong()} {t('Files in “.deleted” of your books folder always stay.')}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {items?.length > 0 && (sure === 'all'
          ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => change(emptyTrash)}>{t('Delete all forever')}</button>
          : <button type="button" className="btn" disabled={busy} onClick={() => setSure('all')}>{t('Empty the trash')}</button>)}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onClose}>{t('Close')}</button>
      </div>
    </Dialog>
  );
}
