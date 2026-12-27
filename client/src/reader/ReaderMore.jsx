// SPDX-License-Identifier: AGPL-3.0-or-later
// everything that is not needed on every page: one list behind one button on the bar of the reader
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import { Keys } from './ReaderSettings.jsx';

// on = it works now. without onClick the book cannot do it, and the row is not there
function Row({ icon, label, hint, on, className = '', onClick }) {
  if (!onClick) return null;
  return (
    <button type="button" className={className} aria-pressed={on} onClick={onClick}>
      <Icon name={icon} /> <span>{label}</span>
      {on ? <Icon name="check" size={16} /> : hint && <kbd>{hint}</kbd>}
    </button>
  );
}

export default function ReaderMore({ ebookId, onAloud, aloud, onTranslate, translating, onAuto, auto, onRuler, ruler, onDraw, drawing, onCut, cutting, onBeside, onFocus }) {
  return (
    <div className="popover popover-menu" role="group" aria-label={t('More')}>
      <div className="book-menu">
        <Row icon="aloud" label={t('Read aloud')} hint="S" on={aloud} onClick={onAloud} />
        <Row icon="translate" label={t('Translation of the chapter')} on={translating} onClick={onTranslate} />
        <Row icon="scroll" label={t('Move the book by itself')} hint="A" on={auto} onClick={onAuto} />
        <Row icon="ruler" label={t('Reading ruler')} hint="R" on={ruler} onClick={onRuler} />
      </div>
      <div className="book-menu">
        <Row icon="pen" label={t('Draw on the page')} hint="P" on={drawing} onClick={onDraw} />
        <Row icon="cut" label={t('Cut out a picture')} on={cutting} onClick={onCut} />
      </div>
      <div className="book-menu">
        <Row icon="expand" label={t('Only the book')} hint="F" onClick={onFocus} />
        <Row icon="beside" label={t('Another book beside')} className="wide-row" onClick={onBeside} />
        <Link to={`/book/${ebookId}`}><Icon name="info" /> <span>{t('About the book')}</span></Link>
      </div>
      <details className="more">
        <summary>{t('Keys in a book')}</summary>
        <Keys />
      </details>
    </div>
  );
}
