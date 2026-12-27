// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { createNote } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';

// free text. ebookId = a thought about this book, without it just a thought
export default function ThoughtForm({ ebookId, onSaved }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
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
    <form className="thought-form" onSubmit={save}>
      <textarea
        rows="4"
        maxLength={5000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && save(e)}
        placeholder={t('What do you think? (Ctrl+Enter to save)')}
        aria-label={t('New thought')}
      />
      <button type="submit" className="btn btn-primary btn-small" disabled={!text.trim() || sending}>{t('Save thought')}</button>
    </form>
  );
}
