// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getNotes, hasCards } from '#api/libraryApi.js';
import { onSync } from '#api/folderApi.js';
import { getNoteReview } from '#api/reviewApi.js';
import EmptyState from '../components/EmptyState.jsx';
import ExportDialog from '../components/ExportDialog.jsx';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import NoteCard from '../components/NoteCard.jsx';
import NoteGrid from '../components/NoteGrid.jsx';
import NoteMap from '../components/NoteMap.jsx';
import PageHeader, { SearchField } from '../components/PageHeader.jsx';
import Popover from '../components/Popover.jsx';
import ThoughtForm from '../components/ThoughtForm.jsx';
import { t } from '../i18n/index.js';
import { findIn } from '../utils/spelling.js';
import ColorDots from '../reader/ColorDots.jsx';
import { formatDate } from '../utils/format.js';
import { booksOf, firstOf, groupsOf, loadList, NOTE_GROUPS, NOTE_SORTS, saveList } from '../utils/noteList.js';
import { onRestored, withoutTrash } from '../utils/noteTrash.js';
import { useKept } from '../utils/kept.js';

const KINDS = [
  ['all', 'All'],
  ['thought', 'Thoughts'],
  ['highlight', 'Comments'],
  ['bookmark', 'Bookmarks'],
  ...(hasCards ? [['question', 'Questions']] : []),
];

const PART = 40; // so many notes are drawn at once, a phone cannot draw a thousand

export default function NotesPage() {
  const navigate = useNavigate();
  const [notes, setNotes] = useKept('notes', []);
  const [status, setStatus] = useKept('notes-status', 'loading');
  const [error, setError] = useState('');
  const [kind, setKind] = useState('all');
  const [asMap, setAsMap] = useState(false);
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const [toReview, setToReview] = useKept('notes-due', 0);
  const [list, setList] = useState(loadList); // the order and the groups
  const [book, setBook] = useState('');
  const [color, setColor] = useState('');
  const [closed, setClosed] = useState(() => new Set()); // groups that are folded
  const [count, setCount] = useState(PART);
  const end = useRef(null);
  const [params] = useSearchParams();
  const wanted = params.get('note'); // a link from another note

  const load = useCallback(async () => {
    try {
      setNotes(withoutTrash(await getNotes()));
      setToReview((await getNoteReview()).length);
      setStatus('ready');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }, [setNotes, setStatus, setToReview]);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);
  useEffect(() => onRestored(load), [load]);

  useEffect(() => {
    if (wanted) setAsMap(false);
    if (wanted && status === 'ready') {
      setCount(Infinity); // it can be far below
      requestAnimationFrame(() => document.getElementById(`note-${wanted}`)?.scrollIntoView({ block: 'center' }));
    }
  }, [wanted, status]);

  async function put(saved) {
    setNotes((prev) => prev.map((n) => (n.id === saved.id ? saved : n)));
    setToReview((await getNoteReview().catch(() => [])).length); // it can have a question now
  }

  const books = useMemo(() => booksOf(notes), [notes]);
  const colors = new Set(notes.filter((n) => n.kind === 'highlight').map((n) => n.color));
  const chosen = notes
    .filter((n) => (!book || n.ebookId === book) && (!color || (n.kind === 'highlight' && n.color === color)))
    .filter((n) => kind === 'all' || (kind === 'question' ? n.question : n.kind === kind));
  const shown = findIn(chosen, (n) => [n.question, n.text, n.quote, n.bookTitle, n.chapter].join(' '), search);
  const groups = groupsOf(shown, list);
  const parts = firstOf(groups, closed, count);
  const allClosed = groups.length > 1 && groups.every(({ id }) => closed.has(id));
  const drawn = parts.reduce((sum, group) => sum + group.notes.length, 0);
  const more = parts.length < groups.length || parts.some((group) => !closed.has(group.id) && group.notes.length < group.count);
  const nameOf = ({ day, book: title, chapter }) => (day ? formatDate(day) : [title ?? t('Without a book'), chapter].filter(Boolean).join(' · '));

  useEffect(() => {
    if (!more || !end.current) return undefined;
    const watch = new IntersectionObserver(([{ isIntersecting }]) => isIntersecting && setCount((now) => now + PART), { rootMargin: '800px' });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [more, drawn, asMap]);

  function changeList(next) {
    setList({ ...list, ...next });
    saveList({ ...list, ...next });
    setClosed(new Set());
  }
  const fold = (id) => setClosed((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  return (
    <section>
      <PageHeader title={t('Notes & thoughts')} count={status === 'ready' ? shown.length : undefined}>
        <SearchField value={search} onChange={setSearch} placeholder={t('Search notes')} />
        <div className="page-icons">
          <Popover quiet icon="filter" label={t('Order and filter')} mark={Boolean(book || color)}>
            <label className="field">
              {t('Sort')}
              <select value={list.sort} onChange={(e) => changeList({ sort: e.target.value })}>
                {Object.entries(NOTE_SORTS).map(([id, { label }]) => <option key={id} value={id}>{t(label)}</option>)}
              </select>
            </label>
            <label className="field">
              {t('Groups')}
              <select value={list.group} onChange={(e) => changeList({ group: e.target.value })}>
                {Object.entries(NOTE_GROUPS).map(([id, { label }]) => <option key={id} value={id}>{t(label)}</option>)}
              </select>
            </label>
            {books.length > 1 && (
              <label className="field">
                {t('Book')}
                <select value={book} onChange={(e) => setBook(e.target.value)}>
                  <option value="">{t('All books')}</option>
                  {books.map(([id, title, number]) => <option key={id} value={id}>{title} ({number})</option>)}
                </select>
              </label>
            )}
            {colors.size > 1 && <div className="field"><span>{t('Color')}</span> <ColorDots label={t('Color')} only={colors} value={color} onPick={(name) => setColor(name === color ? '' : name)} /></div>}
            {(book || color) && <button type="button" className="btn btn-small" onClick={() => { setBook(''); setColor(''); }}>{t('Show all the notes')}</button>}
          </Popover>
          <button type="button" className="btn btn-flat btn-icon" disabled={!notes.length} aria-label={t('Export')} title={t('Export')} onClick={() => setExporting(true)}><Icon name="download" size={18} /></button>
        </div>
        {toReview > 0 && <Link className="btn btn-primary" to="/words/review">{t('Review {number}', { number: toReview })}</Link>}
      </PageHeader>

      <ThoughtForm onSaved={(note) => setNotes((prev) => [note, ...prev])} />

      <div className="filters">
        <div className="segmented" role="group" aria-label={t('Kind')}>
          {KINDS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>{t(label)}</button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label={t('View')}>
          <button type="button" aria-pressed={!asMap} onClick={() => setAsMap(false)}>{t('List')}</button>
          <button type="button" aria-pressed={asMap} onClick={() => setAsMap(true)}>{t('Map')}</button>
        </div>
        {!asMap && list.group !== 'none' && groups.length > 1 && (
          <button type="button" className="btn btn-flat btn-small" onClick={() => setClosed(new Set(allClosed ? [] : groups.map(({ id }) => id)))}>{allClosed ? t('Unfold all') : t('Fold all')}</button>
        )}
      </div>

      {status !== 'ready' && <FetchState status={status} error={error} onRetry={load} what="your notes" />}
      {status === 'ready' && shown.length === 0 && (
        <EmptyState drawing={notes.length ? 'nothing' : 'note'} title={notes.length ? t('Nothing found') : t('No notes yet')} text={!notes.length && t('Write a thought above, or open a book and select some text.')} />
      )}
      {asMap ? <NoteMap notes={shown} /> : parts.map((group) => (
        <section key={group.id} className="note-group">
          {list.group !== 'none' && (
            <h2>
              <button type="button" aria-expanded={!closed.has(group.id)} onClick={() => fold(group.id)}>
                <Icon name="next" size={14} /> <span>{nameOf(group)}</span> <small>{group.count}</small>
              </button>
            </h2>
          )}
          {!closed.has(group.id) && (
            <NoteGrid>
              {group.notes.map((note) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  showBook={list.group === 'none' || list.group === 'day'}
                  focused={note.id === wanted}
                  onLinked={load}
                  onGo={(n) => navigate(`/read/${n.ebookId}?at=${encodeURIComponent(n.position)}`)}
                  onSaved={put}
                  onDeleted={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
                />
              ))}
            </NoteGrid>
          )}
        </section>
      ))}
      {!asMap && more && <div ref={end} className="more-below" aria-hidden="true" />}
      {exporting && <ExportDialog notes={notes} onClose={() => setExporting(false)} />}
    </section>
  );
}
