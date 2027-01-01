// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useState } from 'react';
import { audioSize, getAudioSync, setAudioSync } from '#api/audioApi.js';
import { chooseBooksFolder, resetBooksFolder, setSync, setSyncPassword, syncNow } from '#api/folderApi.js';
import { locale, message, t } from '../i18n/index.js';
import { formatSize } from '../utils/bookFiles.js';
import Dialog from './Dialog.jsx';

// the files that travel between the devices can be under a password
function Password({ sync, busy, onSet }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [error, setError] = useState(''); // next to the field, the end of the window can be out of sight
  const asks = open || sync.ask;

  async function save(e) {
    e.preventDefault();
    if (!(await onSet(password, setError))) return;
    setPassword('');
    setOpen(false);
  }

  return (
    <div className="sync-password">
      {!sync.ask && <p>{sync.locked ? t('These files are under a password.') : t('Anyone who can open the folder can read these files, a cloud too.')}</p>}
      {asks ? (
        <form onSubmit={save}>
          <label>
            {sync.ask ? t('Password from the other device') : t('New password, at least 8 letters')}
            <input type={shown ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoComplete="off" autoFocus={open} />
          </label>
          <label className="switch">
            <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
            {t('Show the password')}
          </label>
          <p className="muted">{t('Set the same password on every device. The books stay ordinary files. A forgotten password can’t be restored, but the notes stay in the library of every device.')}</p>
          <div>
            <button type="submit" className="btn btn-small btn-primary" disabled={busy}>{busy ? t('Please wait…') : t('Set the password')}</button>
            {open && <button type="button" className="btn btn-small btn-flat" disabled={busy} onClick={() => setOpen(false)}>{t('Cancel')}</button>}
          </div>
        </form>
      ) : (
        <>
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => setOpen(true)}>{sync.locked ? t('Another password') : t('Set a password')}</button>
          {sync.locked && <button type="button" className="btn btn-small btn-flat" disabled={busy} onClick={() => onSet(null, setError)}>{t('Remove the password')}</button>}
        </>
      )}
      {error ? <p className="error" role="alert">{error}</p> : sync.error && <p className="error" role="alert">{message(sync.error)}</p>}
    </div>
  );
}

export default function FolderDialog({ folder, onChanged, onFolder, onCalibre, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sync, setState] = useState(null); // { on, devices, last, locked, ask, error }

  const [sound, setSound] = useState(null); // { size, on } of the audiobooks
  const loadSound = async () => setSound({ size: await audioSize(), on: await getAudioSync() });

  useEffect(() => {
    setState(null);
    loadSound().catch(() => {});
    if (folder) syncNow().then(setState).catch((err) => setError(err.message));
  }, [folder]);

  async function change(action, showError = setError) {
    setBusy(true);
    showError('');
    try {
      await action();
      await onChanged();
      return true;
    } catch (err) {
      showError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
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
          {sync?.on && sound && (sound.size > 0 || sound.on) && (
            <label className="switch">
              <input type="checkbox" checked={sound.on} disabled={busy} onChange={(e) => change(async () => { await setAudioSync(e.target.checked); await loadSound(); })} />
              {t('The audiobooks too, now {size}', { size: formatSize(sound.size) })}
            </label>
          )}
          {sync?.on && <Password sync={sync} busy={busy} onSet={(password, showError) => change(async () => setState(await setSyncPassword(password)), showError)} />}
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
