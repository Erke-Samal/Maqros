// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the models that this translation needs are downloaded here, without going to the settings
import { useEffect, useRef, useState } from 'react';
import { cancelLanguage, downloadLanguage, getLanguages } from '#api/languageApi.js';
import { sizeOf, useDownloads } from '../components/Downloads.jsx';
import { t } from '../i18n/index.js';
import { isReady } from './ownTranslator.js';

// way = the models one after another, see findWay(). onReady = all of them are here
export default function MissingLanguages({ way, onReady }) {
  const { list, error, loading, run } = useDownloads(getLanguages);
  const now = way.map((one) => list.find(({ id }) => id === one.id) ?? one);
  const missing = now.filter((one) => !one.has);
  const [working, setWorking] = useState(false);
  const isMine = working || missing.some((one) => one.got !== null); // it can also be a download for another card
  const got = missing.reduce((sum, one) => sum + (one.got ?? 0), 0);
  const all = missing.reduce((sum, one) => sum + one.bytes, 0);
  const ready = isReady(now);
  const done = useRef(onReady);
  done.current = onReady;
  useEffect(() => { if (ready) done.current(); }, [ready]);

  const download = () => run(async () => {
    setWorking(true);
    try {
      for (const one of missing) if (!(await downloadLanguage(one.id))) return; // cancelled
    } finally {
      setWorking(false);
    }
  });

  // a silent site answers nobody for a long time, the button does not wait for it
  const cancel = () => run(async () => {
    await cancelLanguage();
    setWorking(false);
  });

  return (
    <div className="missing-language">
      {isMine ? (
        <>
          <progress value={got} max={all} aria-label={t('Download')} />
          <button type="button" className="btn btn-flat btn-small" onClick={cancel}>{t('Cancel')}</button>
        </>
      ) : (
        <>
          <button type="button" className="btn btn-primary btn-small" disabled={ready || loading} onClick={download}>{t('Download the language, {size}', { size: sizeOf(all) })}</button>
          <small className="muted">{t('Once, then it works without internet')}</small>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
