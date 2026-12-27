// SPDX-License-Identifier: AGPL-3.0-or-later
// Ctrl K: type a few letters and go to a book, a note or a page of the program
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { hasCatalogs } from '#api/catalogApi.js';
import { getEbooks, getNotes } from '#api/libraryApi.js';
import { hasReview } from '#api/reviewApi.js';
import { t } from '../i18n/index.js';
import { findJumps } from '../utils/jumps.js';
import { withoutTrash } from '../utils/noteTrash.js';
import Icon from './Icon.jsx';
import useBack from '../utils/useBack.js';

const PLACES = [
  { to: '/library', icon: 'books', label: 'All books' },
  { to: '/library/reading', icon: 'library', label: 'Reading now' },
  { to: '/library/favorites', icon: 'star', label: 'Favorites' },
  { to: '/library/finished', icon: 'check', label: 'Finished' },
  ...(hasCatalogs ? [{ to: '/catalogs', icon: 'globe', label: 'Catalogs' }] : []),
  { to: '/notes', icon: 'note', label: 'Notes & thoughts' },
  { to: '/words', icon: 'tag', label: 'Words' },
  ...(hasReview ? [{ to: '/words/review', icon: 'review', label: 'Review' }] : []),
  { to: '/stats', icon: 'chart', label: 'Reading time' },
  { to: '/settings', icon: 'gear', label: 'Settings' },
  { to: '/settings?tab=reading', icon: 'gear', label: 'Reading' },
  { to: '/settings?tab=languages', icon: 'gear', label: 'Languages and voices' },
  { to: '/about', icon: 'info', label: 'About' },
];

export default function QuickJump({ onClose }) {
  const navigate = useNavigate();
  const dialog = useRef(null);
  const [text, setText] = useState('');
  const [books, setBooks] = useState([]);
  const [notes, setNotes] = useState([]);
  const [chosen, setChosen] = useState(0);
  useBack(true, onClose);

  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    if (!element.open) element.showModal();
    // what does not come is simply not found
    getEbooks().then(setBooks, () => {});
    getNotes().then((found) => setNotes(withoutTrash(found)), () => {});
    return () => {
      element.close();
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  const found = useMemo(() => findJumps(text, {
    books,
    notes,
    places: PLACES.map((place) => ({ ...place, title: t(place.label) })),
  }), [text, books, notes]);
  const current = Math.min(chosen, found.length - 1);

  function go(jump) {
    onClose();
    navigate(jump.to);
  }

  function onKeyDown(e) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && found.length) {
      e.preventDefault();
      const next = (current + step + found.length) % found.length;
      setChosen(next);
      document.getElementById(`jump-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && found[current] && !e.nativeEvent.isComposing) {
      e.preventDefault();
      go(found[current]);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="dialog jump"
      aria-label={t('Quick jump')}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      <label className="jump-field">
        <Icon name="search" size={20} />
        <input
          autoFocus
          value={text}
          placeholder={t('A book, a note or a page')}
          aria-label={t('Quick jump')}
          role="combobox"
          aria-expanded="true"
          aria-controls="jumps"
          aria-activedescendant={found.length ? `jump-${current}` : undefined}
          onChange={(e) => { setText(e.target.value); setChosen(0); }}
          onKeyDown={onKeyDown}
        />
      </label>
      <ul id="jumps" role="listbox" aria-label={t('Quick jump')}>
        {found.map((jump, i) => (
          <li key={`${jump.icon}${jump.to}${jump.id ?? ''}`} id={`jump-${i}`} role="option" aria-selected={i === current} onPointerMove={() => i !== current && setChosen(i)} onClick={() => go(jump)}>
            <Icon name={jump.icon} />
            <span>{jump.title}</span>
            {jump.more && <small>{jump.more}</small>}
          </li>
        ))}
      </ul>
      {!found.length && <p className="muted jump-none">{t('Nothing found')}</p>}
    </dialog>
  );
}
