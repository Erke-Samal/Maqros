// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'react';
import { chooseBooksFolder, resetBooksFolder, setSync, syncNow } from '#api/folderApi.js';
import { locale, message, t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';

export default function FolderDialog({ folder, onChanged, onFolder, onCalibre, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sync, setState] = useState(null); // { on, devices, last, error }

  useEffect(() => {
    setState(null);
    if (folder) syncNow().then(setState).catch((err) => setError(err.message));
  }, [folder]);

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
          <label className="switch">
            <input type="checkbox" checked={Boolean(sync?.on)} disabled={busy || !sync} onChange={(e) => change(async () => setState(await setSync(e.target.checked)))} />
            {t('Sync between devices')}
          </label>
          <p className="muted">
            {t('Notes, words, places and reading time are written into the folder “maqros-sync” next to the books. Carry the whole folder with Syncthing or a cloud, and choose it on the other device too.')}
          </p>
          {sync?.on && (
            <p className="sync-state" role="status">
              {sync.devices ? t('Other devices: {count}, last news {time}', { count: sync.devices, time: new Date(sync.last).toLocaleString(locale()) }) : t('No other device has written here yet.')}
            </p>
          )}
          {sync?.error && <p className="error" role="alert">{message(sync.error)}</p>}
        </>
      ) : (
        <>
          <p>{t('Your books are kept inside Maqros. They can also be ordinary files in a folder that you choose.')}</p>
          <p className="muted">
            {t('The books move there with readable names. All other books in that folder, and in the folders inside it, are added to the library. So choose a folder only for books.')}
          </p>
        </>
      )}
      <p className="from-calibre">
        {t('All books of any folder, with the folders inside it, can be copied into the library. The files there stay as they are. Plain texts are left out, add them one by one.')}
        <button type="button" className="btn btn-flat" disabled={busy} onClick={() => change(onFolder)}>{t('Add a whole folder')}</button>
      </p>
      <p className="from-calibre">
        {t('Books from a calibre library can be copied here with their covers, series and tags. calibre keeps its own files.')}
        <button type="button" className="btn btn-flat" disabled={busy} onClick={() => change(onCalibre)}>{t('Import from calibre')}</button>
      </p>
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
