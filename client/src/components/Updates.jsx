// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the version, what is new in the next one, and the button that brings it
import { useState } from 'react';
import { installUpdate, openUrl, restart } from '#api/platform.js';
import { language, message, t } from '../i18n/index.js';
import { finishAllTrash } from '../utils/noteTrash.js';
import { look, setAuto, useUpdates } from '../utils/updates.js';

export default function Updates() {
  const { info, news, auto } = useUpdates();
  const [step, setStep] = useState(''); // looking, newest, loading, ready
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState('');
  if (!info) return null;

  async function run(during, work) {
    setError('');
    setStep(during);
    try {
      setStep(await work());
    } catch (err) {
      setStep('');
      setError(message(err.message));
    }
  }
  const check = () => run('looking', async () => (await look() ? '' : 'newest'));
  const install = () => run('loading', async () => {
    setPercent(0);
    await finishAllTrash(); // on Windows the program closes by itself
    await installUpdate(setPercent);
    return 'ready';
  });
  const changes = news?.changes[language] ?? news?.changes.en ?? [];

  return (
    <>
      <p className="muted">{t('Version {version}', { version: info.version })}</p>
      {news && (
        <div className="news">
          <h3>{t('Version {version} is out', { version: news.version })}</h3>
          {changes.length > 0 && <ul>{changes.map((line) => <li key={line}>{line}</li>)}</ul>}
          {step === 'ready' ? (
            <div className="settings-row">
              <button type="button" className="btn btn-primary" onClick={() => run('ready', async () => { await finishAllTrash(); await restart(); return 'ready'; })}>{t('Restart')}</button>
              <span className="muted" role="status">{t('The new version is in its place and starts with the program.')}</span>
            </div>
          ) : news.way === 'install' ? (
            <div className="settings-row">
              <button type="button" className="btn btn-primary" disabled={step === 'loading'} onClick={install}>{t('Update')}</button>
              {step === 'loading' && <progress max="100" value={percent} aria-label={t('Downloading')} />}
            </div>
          ) : news.url && (
            <button type="button" className="btn btn-primary" onClick={() => openUrl(news.url).catch((err) => setError(message(err.message)))}>{t('Download')}</button>
          )}
        </div>
      )}
      {info.asks && step !== 'ready' && (
        <div className="settings-row">
          <button type="button" className="btn btn-small" disabled={step === 'looking' || step === 'loading'} onClick={check}>{t('Check for a new version')}</button>
          <span className="muted" role="status">{step === 'newest' && t('This is the newest version.')}</span>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {info.asks && (
        <>
          <label className="switch">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            {t('Check for a new version once a day')}
          </label>
          <p className="muted">{t('Only a small file with the number of the last version is read. Nothing about you or your books is sent.')}</p>
        </>
      )}
    </>
  );
}
