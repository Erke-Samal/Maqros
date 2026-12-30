// SPDX-License-Identifier: AGPL-3.0-or-later
// everything that is not needed on every page: one list behind one button on the bar of the reader
import { useRef } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import KeyList, { useKeys } from '../components/KeyList.jsx';
import { isComputer } from '../utils/device.js';
import { keyOf } from '../utils/keys.js';
import useLeave from '../utils/useLeave.js';

// on = it works now. without onClick the book cannot do it, and the row is not there
function Row({ icon, label, hint, value, on, className = '', onClick }) {
  if (!onClick) return null;
  return (
    <button type="button" className={className} aria-pressed={on} onClick={onClick}>
      <Icon name={icon} /> <span>{label}</span>
      {value ? <output>{value}</output> : on ? <Icon name="check" size={16} /> : isComputer && hint && <kbd>{hint}</kbd>}
    </button>
  );
}

export default function ReaderMore({ ebookId, onReturn, onFind, onContents, onNotes, place, read, onAloud, aloud, onTranslate, translating, onAuto, auto, onRuler, ruler, onDraw, drawing, onCut, cutting, onBeside, onFocus }) {
  const box = useRef(null);
  useLeave(box);
  const keys = useKeys();
  return (
    <div ref={box} className="popover popover-menu" role="group" aria-label={t('More')}>
      {/* on the bar of a phone there is no room for these three */}
      <div className="book-menu phone-rows">
        <Row icon="undo" label={t('Return')} onClick={onReturn} />
        <Row icon="search" label={t('Find in the book')} onClick={onFind} />
        <Row icon="list" label={onNotes ? t('Contents') : t('Contents and notes')} value={read} onClick={onContents} />
        <Row icon="note" label={t('Notes and highlights')} onClick={onNotes} />
        {place}
      </div>
      <div className="book-menu">
        <Row icon="aloud" label={t('Read aloud')} hint={keyOf('aloud', keys)} on={aloud} onClick={onAloud} />
        <Row icon="translate" label={t('Translation of the chapter')} on={translating} onClick={onTranslate} />
        <Row icon="scroll" label={t('Move the book by itself')} hint={keyOf('auto', keys)} on={auto} onClick={onAuto} />
        <Row icon="ruler" label={t('Reading ruler')} hint={keyOf('ruler', keys)} on={ruler} onClick={onRuler} />
      </div>
      <div className="book-menu">
        <Row icon="pen" label={t('Draw on the page')} hint={keyOf('draw', keys)} on={drawing} onClick={onDraw} />
        <Row icon="cut" label={t('Cut out a picture')} on={cutting} onClick={onCut} />
      </div>
      <div className="book-menu">
        <Row icon="expand" label={t('Only the book')} hint={keyOf('focus', keys)} onClick={onFocus} />
        <Row icon="beside" label={t('Another book beside')} className="wide-row" onClick={onBeside} />
        <Link to={`/book/${ebookId}`}><Icon name="info" /> <span>{t('About the book')}</span></Link>
      </div>
      {isComputer && (
        <details className="more for-keys">
          <summary>{t('Keys in a book')}</summary>
          <KeyList onlyBook />
        </details>
      )}
    </div>
  );
}
