// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useState } from 'react';
import { t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';

export default function SaveSearchDialog({ query, onSave, onClose }) {
  const [name, setName] = useState(query);
  return (
    <Dialog title={t('Save this search')} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); }}>
        <p className="muted">{t('It stands among the shelves, and new books that fit come there by themselves.')}</p>
        <label>{t('Name')}<input autoFocus name="search-name" maxLength={100} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} /></label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>{t('Save')}</button>
        </div>
      </form>
    </Dialog>
  );
}
