// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the reader's own key of DeepL. it is written once and never comes back to the page
import { useEffect, useState } from 'react';
import { getUsage, hasTranslator, setTranslatorKey } from '#api/translatorApi.js';
import { openUrl } from '#api/platform.js';
import { locale, t } from '../i18n/index.js';

const PAGE = 'https://www.deepl.com/pro-api';

export default function TranslatorKey({ onHas }) {
  const [has, setHas] = useState(null);
  const [key, setKey] = useState('');
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    hasTranslator().then(setHas, (err) => setError(err.message));
  }, []);

  useEffect(() => onHas(!!has), [has, onHas]);

  async function run(work) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      setUsage(await setTranslatorKey(key));
      setHas(true);
      setKey('');
    });
  };
  const forget = () => run(async () => {
    await setTranslatorKey(null);
    setHas(false);
    setUsage(null);
  });

  const number = (value) => value.toLocaleString(locale());
  return (
    <>
      <p className="muted">{t('DeepL translates words and whole chapters with your own key. The text that you translate goes to DeepL, the key stays on this device as ordinary text.')}</p>
      {has === false && (
        <form className="settings-row" onSubmit={save}>
          <input name="deepl" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={t('Key of DeepL')} aria-label={t('Key of DeepL')} />
          <button type="submit" className="btn btn-small" disabled={busy || !key.trim()}>{busy ? t('Checking…') : t('Save')}</button>
          <button type="button" className="btn btn-flat btn-small" onClick={() => openUrl(PAGE).catch((err) => setError(err.message))}>{t('Get a key')}</button>
        </form>
      )}
      {has && (
        <div className="settings-row">
          <span>{t('The key is saved')}</span>
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => run(async () => setUsage(await getUsage()))}>{t('How much is used')}</button>
          <button type="button" className="btn btn-flat btn-small" disabled={busy} onClick={forget}>{t('Remove the key')}</button>
        </div>
      )}
      {usage && <p className="muted" role="status">{t('{used} of {limit} letters are used', { used: number(usage.used), limit: number(usage.limit) })}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
