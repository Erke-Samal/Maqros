// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { createNote } from '#api/libraryApi.js';
import Icon from './Icon.jsx';
import { t } from '../i18n/index.js';
import { isComputer } from '../utils/device.js';

// free text. ebookId = a thought about this book, without it just a thought
export default function ThoughtForm({ ebookId, onSaved }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false); // one line until I start to write
  const [sending, setSending] = useState(false);

  async function save(e) {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      onSaved(await createNote({ kind: 'thought', ebookId, text }));
      setText('');
    } catch (err) {
      toast(err.fields?.text ?? err.message);
    }
    setSending(false);
  }

  return (
    <form className={`thought-form${open ? ' open' : ''}`} onSubmit={save}>
      <Icon name="edit" size={18} />
      <textarea
        rows={open ? 4 : 1}
        onFocus={() => setOpen(true)}
        onBlur={() => !text && setOpen(false)}
        maxLength={5000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && save(e)}
        placeholder={isComputer ? t('What do you think? (Ctrl+Enter to save)') : t('What do you think?')}
        aria-label={t('New thought')}
      />
      {(open || text) && <button type="submit" className="btn btn-primary btn-small" disabled={!text.trim() || sending}>{t('Save thought')}</button>}
    </form>
  );
}
