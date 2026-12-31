// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import Recognizer from './Recognizer.jsx';

const MAX_RESULTS = 300;

// search inside the open book. results appear while the rest of the book is still being read
const MARKED = 8000; // ms, on a phone the panel closes after a press, but the words are still marked on the page
let later;

export default function SearchTab({ ready, search, stopSearch, recognizer, onGo }) {
  const [query, setQuery] = useState('');
  const [groups, setGroups] = useState([]);
  const [progress, setProgress] = useState(null); // null = not searching
  const [done, setDone] = useState(false);
  const run = useRef(0); // a new search makes the old one stop

  const chosen = useRef(false);

  // the panel is closed -> remove the marks from the book
  const stop = useRef(stopSearch);
  stop.current = stopSearch;
  useEffect(
    () => () => {
      run.current += 1;
      clearTimeout(later);
      if (chosen.current) later = setTimeout(() => stop.current(), MARKED);
      else stop.current();
    },
    [],
  );

  async function handleSubmit(e) {
    e.preventDefault();
    const text = query.trim();
    if (text.length < 2) return;
    const id = ++run.current;
    clearTimeout(later);
    chosen.current = false;
    stopSearch();
    setGroups([]);
    setDone(false);
    setProgress(0);
    let found = 0;
    try {
      for await (const part of search(text)) {
        if (id !== run.current) return;
        if (part.progress) setProgress(part.progress);
        if (!part.items.length) continue;
        found += part.items.length;
        setGroups((prev) => [...prev, part]);
        if (found >= MAX_RESULTS) break;
      }
    } finally {
      if (id === run.current) {
        setProgress(null);
        setDone(true);
      }
    }
  }

  const count = groups.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <>
      <form className="search book-search" role="search" onSubmit={handleSubmit}>
        <Icon name="search" size={16} />
        <input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} disabled={!ready} placeholder={ready ? t('Find in the book, then Enter') : t('The book is opening…')} aria-label={t('Find in the book')} />
      </form>
      {progress !== null && <div className="progress" role="progressbar" aria-label={t('Searching')}><span style={{ width: `${progress * 100}%` }} /></div>}
      <p className="muted search-count" role="status">
        {(count > 0 || done) && (count >= MAX_RESULTS ? t('First {count} results', { count }) : t('{count} results', { count }))}
        {done && count === 0 && !recognizer && `. ${t('A scanned book without a text layer can’t be searched.')}`}
      </p>
      {recognizer && <Recognizer {...recognizer} />}
      {groups.map((group, i) => (
        <section key={i} className="found">
          <h3>{group.label}</h3>
          {group.items.map(({ target, excerpt }, k) => (
            <button key={k} type="button" onClick={() => { chosen.current = true; onGo(target); }}>
              {excerpt.pre}<mark>{excerpt.match}</mark>{excerpt.post}
            </button>
          ))}
        </section>
      ))}
    </>
  );
}
