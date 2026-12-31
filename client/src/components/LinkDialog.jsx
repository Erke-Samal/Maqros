// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useState } from 'react';
import { getNotes, linkNotes } from '#api/libraryApi.js';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { findIn } from '../utils/spelling.js';
import { withoutTrash } from '../utils/noteTrash.js';
import Dialog from './Dialog.jsx';

const MANY = 60;

// which other notes belong to this one, from all books
export default function LinkDialog({ note, onLinked, onClose }) {
  const { toast } = useApp();
  const [notes, setNotes] = useState(null); // null = still loading
  const [linked, setLinked] = useState(() => new Set(note.links.map((n) => n.id)));
  const [search, setSearch] = useState('');

  useEffect(() => {
    // the linked ones are first
    const first = new Set(note.links.map((n) => n.id));
    getNotes().then(
      (all) => setNotes(withoutTrash(all).filter((n) => n.id !== note.id).sort((a, b) => first.has(b.id) - first.has(a.id))),
      (err) => toast(err.message),
    );
  }, [note, toast]);

  async function toggle(id) {
    try {
      const saved = await linkNotes(note.id, id, !linked.has(id));
      setLinked(new Set(saved.links.map((n) => n.id)));
    } catch (err) {
      toast(err.message);
    }
  }

  function close() {
    onClose();
    onLinked?.();
  }

  const found = findIn(notes ?? [], (n) => [n.question, n.text, n.quote, n.bookTitle, n.chapter].join(' '), search);
  return (
    <Dialog title={t('Linked notes')} onClose={close}>
      <input autoFocus type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Search notes')} aria-label={t('Search notes')} />
      <ul className="link-list">
        {found.slice(0, MANY).map((n) => (
          <li key={n.id}>
            <label>
              <input type="checkbox" checked={linked.has(n.id)} onChange={() => toggle(n.id)} />
              <span><b>{n.question || n.text || n.quote || (n.hasPicture && t('Picture')) || n.chapter || t('Bookmark')}</b><small>{n.bookTitle ?? t('Thought')}</small></span>
            </label>
          </li>
        ))}
      </ul>
      {notes && found.length === 0 && <p className="muted">{t('Nothing found')}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn btn-primary" onClick={close}>{t('Done')}</button>
      </div>
    </Dialog>
  );
}
