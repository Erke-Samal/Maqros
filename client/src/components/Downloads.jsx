// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// big files that are downloaded with a button: voices and languages
import { useCallback, useEffect, useState } from 'react';
import { message, t } from '../i18n/index.js';

const MB = 1024 * 1024;
const LOOK_EVERY = 500;

export const sizeOf = (bytes) => t('{size} MB', { size: Math.round(bytes / MB) });

// load = gives [{ has, got, … }], the same function every time. run(work) shows the mistake of the work and looks again
export function useDownloads(load) {
  const [list, setList] = useState([]);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(0);
  const loading = list.some(({ got }) => got !== null);

  const look = useCallback(() => load().then(setList, (err) => setError(message(err.message))), [load]);
  useEffect(() => { look(); }, [look]);
  // it goes on when the reader leaves this page and comes back.
  // running: the first look can come before the download has begun
  const active = loading || running > 0;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(look, LOOK_EVERY);
    return () => clearInterval(timer);
  }, [active, look]);

  async function run(work) {
    setError('');
    setRunning((many) => many + 1);
    try {
      const done = work();
      look();
      await done;
    } catch (err) {
      setError(message(err.message));
    } finally {
      setRunning((many) => many - 1);
    }
    look();
  }
  return { list, error, loading, look, run };
}

// the buttons of one file, children = what can be done with it when it is here
export function DownloadButtons({ item, loading, onDownload, onCancel, onDelete, children }) {
  if (item.has) {
    return (
      <>
        {children}
        <button type="button" className="btn btn-flat btn-small" onClick={onDelete}>{t('Delete')}</button>
      </>
    );
  }
  if (item.got === null) return <button type="button" className="btn btn-small" disabled={loading} onClick={onDownload}>{t('Download')}</button>;
  return (
    <>
      <progress value={item.got} max={item.bytes} aria-label={t('Download')} />
      <button type="button" className="btn btn-flat btn-small" onClick={onCancel}>{t('Cancel')}</button>
    </>
  );
}
