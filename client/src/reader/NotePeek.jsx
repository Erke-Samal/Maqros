// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useRef } from 'react';
import { setNoteStyle } from '#api/libraryApi.js';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import useLeave from '../utils/useLeave.js';
import ColorDots from './ColorDots.jsx';
import { kindOf } from './colors.js';
import StyleDots from './StyleDots.jsx';
import './lookup.css';

const KINDS = { comment: 'Comment', card: 'Card', plain: 'Highlight' };

// a press on a marked place: what is written there, over the page. a press by mistake costs only one more press
export default function NotePeek({ note, at, onColor, onStyle, onOpen, onDelete, onClose }) {
  const box = useRef(null);
  useLeave(box);
  const kind = kindOf(note);
  const left = Math.min(Math.max(at.x, 176), window.innerWidth - 176);
  const place = at.y < window.innerHeight / 2 ? { top: at.below + 10 } : { bottom: window.innerHeight - at.y + 10 };
  return (
    <section ref={box} className="lookup note-peek" style={{ left, ...place }} aria-label={t(KINDS[kind])}>
      <header>
        <Icon name={{ comment: 'comment', card: 'review', plain: 'pen' }[kind]} size={16} />
        <strong>{t(KINDS[kind])}</strong>
        <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Close')} onClick={onClose}><Icon name="close" size={15} /></button>
      </header>
      {note.question && <p className="lookup-text"><b>{note.question}</b></p>}
      {note.text && <p className="lookup-text lookup-note" dir="auto">{note.text}</p>}
      <div className="lookup-row">
        <ColorDots label={t('Color')} value={note.color} onPick={onColor} />
        {setNoteStyle && <StyleDots value={note.style} onPick={onStyle} />}
        <span className="lookup-ends">
          <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Delete')} title={t('Delete')} onClick={onDelete}><Icon name="trash" size={16} /></button>
          <button type="button" className="btn btn-small" onClick={onOpen}>{t('Open in notes')}</button>
        </span>
      </div>
    </section>
  );
}
