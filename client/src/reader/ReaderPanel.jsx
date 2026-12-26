import { useEffect, useRef } from 'react';
import Icon from '../components/Icon.jsx';
import NoteCard from '../components/NoteCard.jsx';
import ThoughtForm from '../components/ThoughtForm.jsx';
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
          <button type="button" className={current && item.href === current ? 'active' : ''} disabled={!item.href} onClick={() => onGo(item.href)}>
            {item.label}
          </button>
          {item.subitems?.length > 0 && <Toc items={item.subitems} current={current} onGo={onGo} />}
        </li>
      ))}
    </ul>
  );
}

export default function ReaderPanel({ ready, search, stopSearch, tab, onTab, onClose, toc, current, notes, focusedId, onGo, onSaved, onDeleted, ebookId, onObsidian, onDownload }) {
  const places = notes.filter((n) => n.kind !== 'thought');
  const thoughts = notes.filter((n) => n.kind === 'thought');

  useEffect(() => {
    if (focusedId) document.getElementById(`note-${focusedId}`)?.scrollIntoView({ block: 'center' });
  }, [focusedId, tab]);

  // a long table of contents opens at the chapter I am reading
  const bodyRef = useRef(null);
  useEffect(() => {
    if (tab === 'contents') bodyRef.current.querySelector('.active')?.scrollIntoView({ block: 'center' });
  }, [tab]);

  const card = (note) => (
    <NoteCard
      key={note.id}
      note={note}
      focused={note.id === focusedId}
      onGo={(n) => onGo(n.position)}
      onSaved={onSaved}
      onDeleted={onDeleted}
    />
  );

  return (
    <aside className="reader-panel" aria-label="Contents and notes">
      <div className="panel-top">
        <div className="segmented" role="group" aria-label="Panel">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => onTab(id)}>{label}</button>
          ))}
        </div>
        <button type="button" className="btn btn-flat btn-icon" onClick={onClose} aria-label="Close panel">
          <Icon name="close" />
        </button>
      </div>

      <div className="panel-body" ref={bodyRef}>
        {tab === 'contents' && (toc.length ? <Toc items={toc} current={current} onGo={onGo} /> : <p className="muted">This book has no table of contents.</p>)}
        {tab === 'search' && <SearchTab key={String(ready)} ready={ready} search={search} stopSearch={stopSearch} onGo={onGo} />}
        {tab === 'notes' && (
          <>
            {places.length === 0 && <p className="muted">Press the bookmark button, or select text in the book to highlight and comment on it.</p>}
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
          <button type="button" className="btn btn-small" onClick={onObsidian}><Icon name="send" size={15} /> All to Obsidian</button>
          <button type="button" className="btn btn-small" onClick={onDownload}><Icon name="download" size={15} /> .md</button>
        </div>
      )}
    </aside>
  );
}
