// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useEffect, useState } from 'react';
import { addDictionaries, deleteDictionary, getDictionaries } from '#api/dictionaryApi.js';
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
    <Dialog title="Dictionaries" onClose={() => !busy && onClose()}>
      {list.length > 0 && (
        <ul className="dictionaries">
          {list.map(({ id, name, words }) => (
            <li key={id}>
              <span>{name} <small className="muted">{words.toLocaleString('en')} {words === 1 ? 'word' : 'words'}</small></span>
              <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={`Delete ${name}`} title="Delete" disabled={busy} onClick={() => change(() => deleteDictionary(id))}><Icon name="trash" size={15} /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">
        A dictionary works without internet: select a word in a book and press Translate. Maqros reads StarDict and dictd.
        Free ones are on freedict.org. Unpack the archive and choose its folder.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {failed.map(([file, reason]) => <p key={file} className="error" role="alert">{file}: {reason}</p>)}
      <div className="dialog-actions">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>Close</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => change(addDictionaries)}>{busy ? 'Reading…' : 'Choose a folder'}</button>
      </div>
    </Dialog>
  );
}
