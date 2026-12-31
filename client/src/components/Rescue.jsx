// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the file of the library was damaged, so the program has opened an empty one and asks what to do
import { useEffect, useState } from 'react';
import { forgetDamage, getBackups, restoreBackup } from '#api/backupApi.js';
import { message, t } from '../i18n/index.js';
import { day, packPage, startAgain } from '../utils/backups.js';
import Dialog from './Dialog.jsx';

// Enter must not start with an empty library. showModal looks at the attribute, and autoFocus of React does not write it
const first = (button) => button?.setAttribute('autofocus', '');

export default function Rescue() {
  const [copy, setCopy] = useState(null); // createdAt, undefined = there are no copies, null = nothing to ask
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getBackups().then(({ damaged, own }) => damaged && setCopy(own[0]?.createdAt)).catch(() => {});
  }, []);

  async function run(work) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(message(err.message));
      setBusy(false);
    }
  }

  const restore = () => run(async () => {
    const result = await restoreBackup(await packPage(), copy);
    await startAgain(result, '/settings?tab=books'); // it tells there how it went, and older copies are there too
  });
  const startEmpty = () => run(async () => {
    await forgetDamage();
    setCopy(null);
  });

  if (copy === null) return null;
  return (
    // closed without an answer = the next start asks again
    <Dialog title={t('The library could not be read')} onClose={() => !busy && setCopy(null)}>
      <p>{copy
        ? t('Its file is damaged, so an empty library is open now. The books are still here. The last copy with notes, words and places is from {day}. What was changed after it is lost.', { day: day(copy) })
        : t('Its file is damaged, so an empty library is open now, and there is no copy of it yet. The files of the books are still in the folder of the program.')}</p>
      <p className="muted">{t('The damaged file is not deleted, it is in the folder “damaged” next to the library.')}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" disabled={busy} onClick={startEmpty}>{t('Start with an empty library')}</button>
        {copy && <button type="button" ref={first} className="btn btn-primary" disabled={busy} onClick={restore}>{busy ? t('Please wait…') : t('Restore the copy of {day}', { day: day(copy) })}</button>}
      </div>
    </Dialog>
  );
}
