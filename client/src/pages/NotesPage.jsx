// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getNotes } from '#api/libraryApi.js';
import { onSync } from '#api/folderApi.js';
import EmptyState from '../components/EmptyState.jsx';
import ExportDialog from '../components/ExportDialog.jsx';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import NoteCard from '../components/NoteCard.jsx';
import PageHeader, { SearchField } from '../components/PageHeader.jsx';
import ThoughtForm from '../components/ThoughtForm.jsx';
import { t } from '../i18n/index.js';

const KINDS = [
  ['all', 'All'],
  ['thought', 'Thoughts'],
  ['highlight', 'Comments'],
  ['bookmark', 'Bookmarks'],
];

export default function NotesPage() {
  const navigate = useNavigate();
  const [notes, setNotes] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [kind, setKind] = useState('all');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    try {
      setNotes(await getNotes());
      setStatus('ready');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }, []);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);

  const text = search.trim().toLowerCase();
  const shown = notes
    .filter((n) => kind === 'all' || n.kind === kind)
    .filter((n) => [n.text, n.quote, n.bookTitle, n.chapter].join(' ').toLowerCase().includes(text));

  return (
    <section>
      <PageHeader title={t('Notes & thoughts')} count={status === 'ready' ? shown.length : undefined}>
        <SearchField value={search} onChange={setSearch} placeholder={t('Search notes')} />
        <button type="button" className="btn" disabled={!notes.length} onClick={() => setExporting(true)}>
          <Icon name="download" size={14} /> {t('Export')}
        </button>
      </PageHeader>

      <ThoughtForm onSaved={(note) => setNotes((prev) => [note, ...prev])} />

      <div className="filters">
        <div className="segmented" role="group" aria-label={t('Kind')}>
          {KINDS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>{t(label)}</button>
          ))}
        </div>
      </div>

      {status !== 'ready' && <FetchState status={status} error={error} onRetry={load} what="your notes" />}
      {status === 'ready' && shown.length === 0 && (
        <EmptyState icon="note" title={notes.length ? t('Nothing found') : t('No notes yet')} text={!notes.length && t('Write a thought above, or open a book and select some text.')} />
      )}
      <ul className="notes notes-wide">
        {shown.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            showBook
            onGo={(n) => navigate(`/read/${n.ebookId}?at=${encodeURIComponent(n.position)}`)}
            onSaved={(saved) => setNotes((prev) => prev.map((n) => (n.id === saved.id ? saved : n)))}
            onDeleted={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
          />
        ))}
      </ul>
      {exporting && <ExportDialog notes={notes} onClose={() => setExporting(false)} />}
    </section>
  );
}
