// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext.js';
import { askNote, deleteNote, hasCards, pictureUrl, setNoteColor, updateNote } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { formatDate } from '../utils/format.js';
import { finishTrash, restoreNote, trashNote } from '../utils/noteTrash.js';
import ColorDots from '../reader/ColorDots.jsx';
import { colorOf } from '../reader/colors.js';
import { usePhone } from '../utils/useWide.js';
import ExportDialog from './ExportDialog.jsx';
import Icon from './Icon.jsx';
import LinkDialog from './LinkDialog.jsx';
import Popover from './Popover.jsx';

const LONG = 320; // letters, a longer quote is shown in part

// a bookmark, a quote with a comment or a thought. used in the reader and on the notes page
// onGo = show this place in the book, onLinked = the other note has a new link too
export default function NoteCard({ note, onGo, onSaved, onDeleted, onLinked, showBook, focused }) {
  const { toast } = useApp();
  const [draft, setDraft] = useState(null); // null = not editing
  const [asking, setAsking] = useState(null); // the question while I write it
  const [linking, setLinking] = useState(false);
  const [whole, setWhole] = useState(false);
  const phone = usePhone();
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

  async function ask(e) {
    e.preventDefault();
    try {
      onSaved(await askNote(note.id, asking));
      setAsking(null);
    } catch (err) {
      toast(err.fields?.question ?? err.message);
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

  function remove() {
    trashNote(note.id, () => deleteNote(note.id), (err) => toast(err.message));
    onDeleted(note.id);
    toast(t('Note deleted'), { label: t('Undo'), onClick: () => restoreNote(note.id), onEnd: () => finishTrash(note.id) });
  }

  // a phone has no place for all of them in a row
  const rest = [
    hasCards && (note.quote || note.text || note.hasPicture) && { id: 'question', icon: 'review', name: t('Question'), run: () => setAsking(note.question ?? '') },
    hasCards && { id: 'link', icon: 'link', name: t('Link'), run: () => setLinking(true) },
    { id: 'export', icon: 'download', name: t('Export'), run: () => setExporting(true) },
    { id: 'delete', icon: 'trash', name: t('Delete note'), run: remove },
  ].filter(Boolean);
  const long = note.quote?.length > LONG;

  return (
    <li className={`note note-${note.kind}${focused ? ' note-focused' : ''}`} id={`note-${note.id}`}>
      <p className="note-meta">
        <Icon name={{ bookmark: 'bookmark', highlight: 'comment', thought: 'note' }[note.kind]} size={14} />
        <span>{(showBook && note.bookTitle) || note.chapter || (note.kind === 'thought' ? t('Thought') : t('Bookmark'))}</span>
        <time>{formatDate(note.createdAt)}</time>
      </p>
      {asking === null ? (
        note.question && <p className="note-question"><Icon name="review" size={14} /> <b>{note.question}</b></p>
      ) : (
        <form onSubmit={ask}>
          <textarea
            autoFocus
            rows="2"
            maxLength={1000}
            value={asking}
            placeholder={t('What does this note answer?')}
            onChange={(e) => setAsking(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && ask(e)}
            aria-label={t('Question')}
          />
          <p className="muted">{t('The question comes in the review, the note is the answer. Without a question it does not come.')}</p>
          <div className="note-actions">
            <button type="submit" className="btn btn-primary btn-small">{t('Save')}</button>
            <button type="button" className="btn btn-small" onClick={() => setAsking(null)}>{t('Cancel')}</button>
          </div>
        </form>
      )}
      {note.hasPicture && <img className="note-picture" src={pictureUrl(note.id)} alt={t('Cut out of the page')} style={{ borderColor: colorOf(note) }} />}
      {note.quote && <blockquote className={long && !whole ? 'quote-cut' : undefined} style={{ borderColor: colorOf(note) }}>{note.quote}</blockquote>}
      {long && <button type="button" className="btn btn-flat btn-small quote-more" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? t('Show less') : t('Show all')}</button>}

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

      {note.links?.length > 0 && (
        <ul className="note-links" aria-label={t('Linked notes')}>
          {note.links.map((other) => (
            <li key={other.id}>
              <Link to={other.ebookId && other.position ? `/read/${other.ebookId}?at=${encodeURIComponent(other.position)}` : `/notes?note=${other.id}`}>
                <Icon name="link" size={13} /> <span>{other.text || t('Bookmark')}{other.bookTitle && <small> · {other.bookTitle}</small>}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {draft === null && asking === null && !note.saving && (
        <div className="note-actions">
          {onGo && note.position && (
            <button type="button" className="btn btn-flat btn-small" onClick={() => onGo(note)}>{t('Go to page')}</button>
          )}
          <button type="button" className="btn btn-flat btn-small" onClick={() => setDraft(note.text ?? '')}>
            {note.text ? t('Edit') : t('Comment')}
          </button>
          {phone ? (
            <Popover quiet icon="more" label={t('More')}>
              {(close) => (
                <>
                  {note.kind === 'highlight' && <ColorDots label={t('Color')} value={note.color} onPick={(color) => { close(); changeColor(color); }} />}
                  <div className="book-menu">
                  {rest.map(({ id, icon, name, run }) => <button key={id} type="button" onClick={() => { close(); run(); }}><Icon name={icon} size={18} /> {name}</button>)}
                  </div>
                </>
              )}
            </Popover>
          ) : rest.map(({ id, icon, name, run }) => (id === 'delete' ? (
            <button key={id} type="button" className="btn btn-flat btn-small btn-icon" onClick={run} aria-label={name} title={t('Delete')}><Icon name={icon} size={15} /></button>
          ) : <button key={id} type="button" className="btn btn-flat btn-small" onClick={run}>{name}</button>))}
          {!phone && note.kind === 'highlight' && <ColorDots label={t('Color')} value={note.color} onPick={changeColor} />}
        </div>
      )}
      {linking && <LinkDialog note={note} onLinked={onLinked} onClose={() => setLinking(false)} />}
      {exporting && <ExportDialog note={note} onClose={() => setExporting(false)} />}
    </li>
  );
}
