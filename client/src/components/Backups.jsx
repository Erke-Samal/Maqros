// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the whole library in one file, and back
import { useEffect, useState } from 'react';
import { audioSize } from '#api/audioApi.js';
import { getBackups, restoreBackup, saveBackup, undoRestore } from '#api/backupApi.js';
import { useApp } from '../context/AppContext.js';
import { message, t } from '../i18n/index.js';
import { day, DONE, packPage, startAgain } from '../utils/backups.js';
import { formatSize } from '../utils/bookFiles.js';
import { finishAllTrash } from '../utils/noteTrash.js';

const KEEP_DAYS = 30; // the same as in core/src/backup.rs

const today = () => new Date().toLocaleDateString('sv'); // 2026-12-29

export default function Backups() {
  const { confirm } = useApp();
  const [backups, setBackups] = useState(null);
  const [withBooks, setWithBooks] = useState(true);
  const [withAudio, setWithAudio] = useState(false);
  const [sound, setSound] = useState(0); // bytes of the recordings on this device
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(null); // how many books had no file
  const [done] = useState(() => JSON.parse(sessionStorage.getItem(DONE)));

  useEffect(() => {
    sessionStorage.removeItem(DONE);
    audioSize().then(setSound).catch(() => {});
    getBackups().then(setBackups).catch((err) => setError(message(err.message)));
  }, []);

  async function run(name, work) {
    setBusy(name);
    setError('');
    setSaved(null);
    try {
      await finishAllTrash(); // notes that are deleted already must not come along
      await work();
    } catch (err) {
      setError(message(err.message));
    } finally {
      setBusy('');
    }
  }

  const save = () => run('save', async () => setSaved(await saveBackup(`maqros-${today()}.zip`, { books: withBooks, audio: withAudio }, await packPage())));

  const restore = (copy) => confirm({
    title: t('Restore the library?'),
    text: t('Books, notes, words and settings become as they are in the copy. Your present library is kept for 30 days, and you can return to it.'),
    action: copy ? t('Restore') : t('Choose a file'),
    calm: true,
    onYes: () => run('restore', async () => {
      const result = await restoreBackup(await packPage(), copy);
      if (result) await startAgain(result);
    }),
  });

  const undo = () => confirm({
    title: t('Return to the library before the restore?'),
    text: t('The two libraries change places. The present one is kept for 30 days.'),
    action: t('Return'),
    calm: true,
    onYes: () => run('restore', async () => {
      await undoRestore(await packPage());
      await startAgain({});
    }),
  });

  return (
    <section className="backups">
      <h2>{t('Backup')}</h2>
      <p className="muted">{t('One file with notes, words, places, covers, settings and, if you like, the books. Passwords are not in it. Anyone who has the file can read it.')}</p>
      <label className="switch">
        <input type="checkbox" checked={withBooks} disabled={Boolean(busy)} onChange={(e) => setWithBooks(e.target.checked)} />
        {t('With the books')}
      </label>
      {sound > 0 && (
        <label className="switch">
          <input type="checkbox" checked={withAudio} disabled={Boolean(busy)} onChange={(e) => setWithAudio(e.target.checked)} />
          {t('With the audiobooks, now {size}', { size: formatSize(sound) })}
        </label>
      )}
      <div className="settings-row">
        <button type="button" className="btn btn-small btn-primary" disabled={Boolean(busy)} onClick={save}>{busy === 'save' ? t('Please wait…') : t('Save a backup')}</button>
        <button type="button" className="btn btn-small" disabled={Boolean(busy)} onClick={() => restore()}>{busy === 'restore' ? t('Please wait…') : t('Restore from a file')}</button>
      </div>
      <div role="status">
        {saved !== null && <p>{saved ? t('The backup is saved, but {count} books had no file.', { count: saved }) : t('The backup is saved.')}</p>}
        {done && <p>{t('The library is restored.')}</p>}
        {done?.missing > 0 && <p>{t('{count} books have no file here. Add the same file again, and the book opens with all its notes.', { count: done.missing })}</p>}
        {done?.folderGone && <p>{t('The books folder of the copy is not on this device, so the books are kept inside Maqros.')}</p>}
        {done?.syncOff && <p>{t('Sync between devices is off now. If you turn it on, newer changes come back from the folder.')}</p>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {backups?.before && (
        <div className="settings-row">
          <span>{t('The library before the restore is kept until {day}.', { day: day(backups.before + KEEP_DAYS * 24 * 60 * 60 * 1000) })}</span>
          <button type="button" className="btn btn-small" disabled={Boolean(busy)} onClick={undo}>{t('Return to it')}</button>
        </div>
      )}
      {backups?.own.length > 0 && (
        <>
          <p className="muted">{t('Once a week Maqros makes a copy without the books by itself. It is on this device, so it does not help if the device is lost.')}</p>
          <ul className="own-copies">
            {backups.own.map(({ createdAt, sizeBytes }) => (
              <li key={createdAt}>
                <span>{day(createdAt)} <small className="muted">{formatSize(sizeBytes)}</small></span>
                <button type="button" className="btn btn-flat btn-small" aria-label={t('Restore the copy of {day}', { day: day(createdAt) })} disabled={Boolean(busy)} onClick={() => restore(createdAt)}>{t('Restore')}</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
