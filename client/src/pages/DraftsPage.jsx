// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// everything that the reader writes
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteDraft, getDrafts } from '#api/draftApi.js';
import { onSync } from '#api/folderApi.js';
import { inTrash } from '../utils/trash.js';
import FetchState from '../components/FetchState.jsx';
import Glide, { orderOf } from '../components/Glide.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader, { SearchField } from '../components/PageHeader.jsx';
import Popover from '../components/Popover.jsx';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { findIn } from '../utils/spelling.js';
import { formatDate } from '../utils/format.js';
import { useKept } from '../utils/kept.js';
import { finishTrash, onRestored, restoreNote, trashNote, withoutTrash } from '../utils/noteTrash.js';
import { KINDS, kindOf } from '../writing/kinds.js';
import './writing.css';

const Kinds = ({ className }) => (
  <ul className={`draft-kinds ${className}`}>
    {KINDS.map(({ id, label, about, icon }) => (
      <li key={id}><Link to={`/write/${crypto.randomUUID()}?new=${id}`}><Icon name={icon} size={22} /><span>{t(label)}<small>{t(about)}</small></span></Link></li>
    ))}
  </ul>
);

export default function DraftsPage() {
  const { toast } = useApp();
  const [drafts, setDrafts] = useKept('drafts', []);
  const [status, setStatus] = useKept('drafts-status', 'loading');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    try {
      setDrafts(withoutTrash(await getDrafts()));
      setStatus('ready');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }, [setDrafts, setStatus]);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);
  useEffect(() => onRestored(load), [load]);

  function remove({ id, title }) {
    trashNote(id, () => deleteDraft(id), (err) => toast(err.message));
    setDrafts((prev) => prev.filter((draft) => draft.id !== id));
    toast(inTrash(t('In the trash: {title}', { title: title || t('Without a title') })), { icon: 'trash', label: t('Undo'), onClick: () => restoreNote(id), onEnd: () => finishTrash(id) });
  }

  const shown = findIn(drafts, (draft) => [draft.title, draft.author, draft.start].join(' '), search);

  return (
    <section className="drafts-page">
      <PageHeader title={t('My texts')} count={status === 'ready' && drafts.length ? shown.length : undefined}>
        {drafts.length > 5 && <SearchField value={search} onChange={setSearch} placeholder={t('Search my texts')} />}
        {drafts.length > 0 && <Popover icon="plus" label={t('New text')} className="btn btn-primary"><Kinds className="in-popover" /></Popover>}
      </PageHeader>
      {status !== 'ready' && <FetchState status={status} what="your texts" error={error} onRetry={load} />}
      {status === 'ready' && !drafts.length && (
        <div className="drafts-empty">
          <h2>{t('What shall we write?')}</h2>
          <p>{t('A finished text becomes a book in the library, or a file for others.')}</p>
          <Kinds className="as-cards" />
        </div>
      )}
      <Glide order={orderOf(shown)} className="drafts">
        {shown.map((draft) => (
          <li key={draft.id} className="draft-card">
            <Link to={`/write/${draft.id}`}>
              <strong dir="auto">{draft.title || t('Without a title')}</strong>
              {draft.start && <p dir="auto">{draft.start}</p>}
              <small><Icon name={kindOf(draft.kind).icon} size={14} />{[t('{count} words', { count: draft.words }), formatDate(draft.updatedAt)].join(' · ')}</small>
            </Link>
            <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Delete {title}', { title: draft.title || t('Without a title') })} title={t('Delete')} onClick={() => remove(draft)}><Icon name="trash" size={15} /></button>
          </li>
        ))}
      </Glide>
    </section>
  );
}
