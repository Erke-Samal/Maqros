// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { message, t } from '../i18n/index.js';
import { loadDays, loadTrash, setDays } from '../utils/trash.js';
import Icon from './Icon.jsx';

const TERMS = [7, 14, 30, 90];

export default function TrashSettings() {
  const { confirm, showTrash, toast } = useApp();
  const [keep, setKeep] = useState(null);

  useEffect(() => {
    loadDays().then(setKeep, (err) => toast(message(err.message)));
  }, [toast]);

  async function save(days) {
    try {
      await setDays(days);
      setKeep(days);
    } catch (err) {
      toast(message(err.message));
    }
  }

  async function choose(days) {
    const isShorter = days > 0 && (keep === 0 || days < keep);
    if (!isShorter || !(await loadTrash().catch(() => [])).length) return save(days);
    confirm({
      title: t('Keep deleted things for a shorter time?'),
      text: t('What is in the trash for longer than {count} days is deleted forever now.', { count: days }),
      action: t('Change'),
      onYes: () => save(days),
    });
  }

  if (keep === null) return null;
  const terms = TERMS.includes(keep) || keep === 0 ? TERMS : [...TERMS, keep].sort((a, b) => a - b);
  return (
    <section className="trash-settings">
      <h2>{t('Trash')}</h2>
      <p className="muted">{t('Deleted books, notes, words and texts wait here.')} {t('You can return them until their time is over.')}</p>
      <label className="field">
        {t('Delete forever after')}
        <select value={keep} onChange={(e) => choose(Number(e.target.value))}>
          {terms.map((days) => <option key={days} value={days}>{t('{count} days', { count: days })}</option>)}
          <option value={0}>{t('Never')}</option>
        </select>
      </label>
      <div className="settings-row">
        <button type="button" className="btn btn-small" onClick={showTrash}><Icon name="trash" size={16} /> {t('Open the trash')}</button>
      </div>
    </section>
  );
}
