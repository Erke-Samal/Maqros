// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useRef } from 'react';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import useLeave from '../utils/useLeave.js';
import './lookup.css';

// a note of the book next to its number. note = { mark, text, href, lang, x, y, below }
export default function Footnote({ note, onGo, onClose }) {
  const box = useRef(null);
  useLeave(box);
  const left = Math.min(Math.max(note.x, 176), window.innerWidth - 176);
  const place = note.y < window.innerHeight / 2 ? { top: note.below + 10 } : { bottom: window.innerHeight - note.y + 10 };
  return (
    <section ref={box} className="lookup" style={{ left, ...place }} aria-label={t('Footnote')}>
      <header>
        <strong>{note.mark}</strong>
        {onGo && <button type="button" className="btn btn-flat btn-small" onClick={onGo}>{t('Go to the note')}</button>}
        <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Close')} onClick={onClose}><Icon name="close" size={15} /></button>
      </header>
      <div className="lookup-text lookup-note" dir="auto" lang={note.lang || undefined}>{note.text}</div>
    </section>
  );
}
