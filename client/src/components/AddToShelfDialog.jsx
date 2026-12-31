// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useState } from 'react';
import { t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';

// names = the shelves that are here already
export default function AddToShelfDialog({ names, onChoose, onClose }) {
  const [fresh, setFresh] = useState('');
  return (
    <Dialog title={t('To a shelf')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (fresh.trim()) onChoose(fresh.trim());
        }}
      >
        <div className="shelf-names">
          {names.map((name) => <button key={name} type="button" onClick={() => onChoose(name)}>{name}</button>)}
          <input autoFocus name="shelf" maxLength={100} value={fresh} placeholder={t('New shelf')} aria-label={t('New shelf')} onChange={(e) => setFresh(e.target.value)} />
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={!fresh.trim()}>{t('Add')}</button>
        </div>
      </form>
    </Dialog>
  );
}
