// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import NoteCard from '../components/NoteCard.jsx';
import ThoughtForm from '../components/ThoughtForm.jsx';
import { t } from '../i18n/index.js';
import ColorDots from './ColorDots.jsx';
import SearchTab from './SearchTab.jsx';

const TABS = [
  ['contents', 'Contents'],
  ['search', 'Search'],
  ['notes', 'Marks'],
  ['thoughts', 'Thoughts'],
];

function Toc({ items, current, onGo }) {
  return (
    <ul className="toc">
      {items.map((item, i) => (
        <li key={i}>
          <button type="button" className={current && item.href === current ? 'active' : ''} aria-current={current && item.href === current ? 'location' : undefined} disabled={!item.href} onClick={() => onGo(item.href)}>
            {item.label}
          </button>
          {item.subitems?.length > 0 && <Toc items={item.subitems} current={current} onGo={onGo} />}
        </li>
      ))}
    </ul>
  );
}

export default function ReaderPanel({ ready, search, stopSearch, recognizer, tab, onTab, onClose, toc, current, notes, drawn, focusedId, onGo, onSaved, onDeleted, onLinked, ebookId, onExport }) {
  const [color, setColor] = useState(null); // show only this color, null = everything
  const marks = notes.filter((n) => n.kind !== 'thought');
  const colors = new Set(marks.filter((n) => n.kind === 'highlight').map((n) => n.color));
  const manyColors = colors.size > 1;
  // a note opened from the page is always visible
  const places = marks.filter((n) => !color || !manyColors || (n.kind === 'highlight' && n.color === color) || n.id === focusedId);
  const thoughts = notes.filter((n) => n.kind === 'thought');

  const bodyRef = useRef(null);
  useEffect(() => {
    if (focusedId) bodyRef.current.querySelector(`#${CSS.escape(`note-${focusedId}`)}`)?.scrollIntoView({ block: 'center' });
  }, [focusedId, tab]);

  // a long table of contents opens at the chapter I am reading
  useEffect(() => {
    if (tab === 'contents') bodyRef.current.querySelector('.active')?.scrollIntoView({ block: 'center' });
  }, [tab]);

  const card = (note) => (
    <NoteCard
      key={note.id}
      note={note}
      focused={note.id === focusedId}
      onGo={(n) => onGo(n.position, n)}
      onSaved={onSaved}
      onDeleted={onDeleted}
      onLinked={onLinked}
    />
  );

  return (
    <aside className="reader-panel" aria-label={t('Contents and notes')}>
      <div className="panel-top">
        <div className="segmented" role="group" aria-label={t('Panel')}>
          {TABS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => onTab(id)}>{t(label)}</button>
          ))}
        </div>
        <button type="button" className="btn btn-flat btn-icon" onClick={onClose} aria-label={t('Close panel')}>
          <Icon name="close" />
        </button>
      </div>

      <div className="panel-body" ref={bodyRef}>
        {tab === 'contents' && (toc.length ? <Toc items={toc} current={current} onGo={onGo} /> : <p className="muted">{t('This book has no table of contents.')}</p>)}
        {tab === 'search' && <SearchTab key={String(ready)} ready={ready} search={search} stopSearch={stopSearch} recognizer={recognizer} onGo={onGo} />}
        {tab === 'notes' && (
          <>
            {manyColors && <div className="color-filter">{t('Show only')} <ColorDots label={t('Show only')} only={colors} value={color} onPick={(name) => setColor(name === color ? null : name)} /></div>}
            {drawn.length > 0 && (
              <p className="drawn-pages">
                {t('Drawn on pages')}: {drawn.map((page) => <button key={page} type="button" onClick={() => onGo(page)}>{page + 1}</button>)}
              </p>
            )}
            {marks.length === 0 && drawn.length === 0 && <p className="muted">{t('Press the bookmark button, or select text in the book to highlight and comment on it.')}</p>}
            <ul className="notes">{places.map(card)}</ul>
          </>
        )}
        {tab === 'thoughts' && (
          <>
            <ThoughtForm ebookId={ebookId} onSaved={onSaved} />
            <ul className="notes">{thoughts.map(card)}</ul>
          </>
        )}
      </div>

      {(tab === 'notes' || tab === 'thoughts') && notes.length > 0 && (
        <div className="panel-bottom">
          <button type="button" className="btn btn-small" onClick={onExport}><Icon name="download" size={15} /> {t('Export notes')}</button>
        </div>
      )}
    </aside>
  );
}
