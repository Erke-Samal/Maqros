// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { deleteNote, setNoteColor, updateNote } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { formatDate } from '../utils/format.js';
import ColorDots from '../reader/ColorDots.jsx';
import { colorOf } from '../reader/colors.js';
import ExportDialog from './ExportDialog.jsx';
import Icon from './Icon.jsx';

// a bookmark, a quote with a comment or a thought. used in the reader and on the notes page
// onGo = show this place in the book
export default function NoteCard({ note, onGo, onSaved, onDeleted, showBook, focused }) {
  const { toast } = useApp();
  const [draft, setDraft] = useState(null); // null = not editing
  const [exporting, setExporting] = useState(false);

  async function save(e) {
    e.preventDefault();
    try {
      onSaved(await updateNote(note.id, draft));
      setDraft(null);
    } catch (err) {
      toast(err.fields?.text ?? err.message);
    }
  }

  async function changeColor(color) {
    onSaved({ ...note, color }); // the page doesn't wait
    try {
      onSaved(await setNoteColor(note.id, color));
    } catch (err) {
      onSaved(note);
      toast(err.message);
    }
  }

  async function remove() {
    try {
      await deleteNote(note.id);
      onDeleted(note.id);
    } catch (err) {
      toast(err.message);
    }
  }

  return (
    <li className={`note note-${note.kind}${focused ? ' note-focused' : ''}`} id={`note-${note.id}`}>
      <p className="note-meta">
        <Icon name={{ bookmark: 'bookmark', highlight: 'comment', thought: 'note' }[note.kind]} size={14} />
        <span>{(showBook && note.bookTitle) || note.chapter || (note.kind === 'thought' ? t('Thought') : t('Bookmark'))}</span>
        <time>{formatDate(note.createdAt)}</time>
      </p>
      {note.quote && <blockquote style={{ borderColor: colorOf(note) }}>{note.quote}</blockquote>}

      {draft === null ? (
        note.text && <p className="note-text">{note.text}</p>
      ) : (
        <form onSubmit={save}>
          <textarea autoFocus rows="4" maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={t('Note text')} />
          <div className="note-actions">
            <button type="submit" className="btn btn-primary btn-small">{t('Save')}</button>
            <button type="button" className="btn btn-small" onClick={() => setDraft(null)}>{t('Cancel')}</button>
          </div>
        </form>
      )}

      {draft === null && !note.saving && (
        <div className="note-actions">
          {onGo && note.position && (
            <button type="button" className="btn btn-flat btn-small" onClick={() => onGo(note)}>{t('Go to page')}</button>
          )}
          <button type="button" className="btn btn-flat btn-small" onClick={() => setDraft(note.text ?? '')}>
            {note.text ? t('Edit') : t('Comment')}
          </button>
          <button type="button" className="btn btn-flat btn-small" onClick={() => setExporting(true)}>{t('Export')}</button>
          <button type="button" className="btn btn-flat btn-small btn-icon" onClick={remove} aria-label={t('Delete note')} title={t('Delete')}>
            <Icon name="trash" size={15} />
          </button>
          {note.kind === 'highlight' && <ColorDots label={t('Color')} value={note.color} onPick={changeColor} />}
        </div>
      )}
      {exporting && <ExportDialog note={note} onClose={() => setExporting(false)} />}
    </li>
  );
}
