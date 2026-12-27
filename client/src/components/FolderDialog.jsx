// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { chooseBooksFolder, resetBooksFolder } from '#api/folderApi.js';
import { t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';

export default function FolderDialog({ folder, onChanged, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function change(action) {
    setBusy(true);
    setError('');
    try {
      await action();
      await onChanged();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <Dialog title={t('Books folder')} onClose={() => !busy && onClose()}>
      {folder ? (
        <>
          <p>{t('Your books are ordinary files in')} <strong className="folder-path">{folder}</strong></p>
          <p className="muted">
            {t('Every book you put there appears in the library. If you delete a book here, its file moves to the hidden folder “.deleted” inside. When you change the folder, the books are copied and the old files stay.')}
          </p>
        </>
      ) : (
        <>
          <p>{t('Your books are kept inside Maqros. They can also be ordinary files in a folder that you choose.')}</p>
          <p className="muted">
            {t('The books move there with readable names. All other books in that folder, and in the folders inside it, are added to the library. So choose a folder only for books.')}
          </p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {folder && <button type="button" className="btn" disabled={busy} onClick={() => change(resetBooksFolder)}>{t('Keep inside Maqros')}</button>}
        <button type="button" className="btn" disabled={busy} onClick={onClose}>{t('Close')}</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => change(chooseBooksFolder)}>
          {busy ? t('Moving the books…') : folder ? t('Another folder') : t('Choose a folder')}
        </button>
      </div>
    </Dialog>
  );
}
