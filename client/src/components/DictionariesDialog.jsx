// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useState } from 'react';
import { addDictionaries, deleteDictionary, getDictionaries } from '#api/dictionaryApi.js';
import { message, t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';

export default function DictionariesDialog({ onClose }) {
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState([]); // [file, reason]

  const load = useCallback(async () => setList(await getDictionaries()), []);
  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, [load]);

  async function change(action) {
    setBusy(true);
    setError('');
    setFailed([]);
    try {
      const report = await action();
      setFailed(report?.failed ?? []);
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <Dialog title={t('Offline dictionaries')} onClose={() => !busy && onClose()}>
      {list.length > 0 && (
        <ul className="dictionaries">
          {list.map(({ id, name, words }) => (
            <li key={id}>
              <span>{name} <small className="muted">{t('{count} words', { count: words })}</small></span>
              <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Delete {title}', { title: name })} title={t('Delete')} disabled={busy} onClick={() => change(() => deleteDictionary(id))}><Icon name="trash" size={15} /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">
        {t('Explanations of words from your own dictionaries, without internet. Select a word in a book and press Translate: the article stands under the translation. Maqros reads StarDict and dictd, free ones are on freedict.org. Unpack the archive and choose its folder.')}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {failed.map(([file, reason]) => <p key={file} className="error" role="alert">{file}: {message(reason)}</p>)}
      <div className="dialog-actions">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>{t('Close')}</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => change(addDictionaries)}>{busy ? t('Reading…') : t('Choose a folder')}</button>
      </div>
    </Dialog>
  );
}
