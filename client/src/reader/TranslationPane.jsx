// SPDX-License-Identifier: AGPL-3.0-or-later
// the translation of the chapter on the other half of the window, it follows the book
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { message, t } from '../i18n/index.js';
import { LINES } from './settings.js';
import { getTarget, languageOptions, saveTarget } from './translator.js';
import { markRange } from './useReadAloud.js';
import { useTranslation } from './useTranslation.js';
import './translation.css';

export default function TranslationPane({ view, place, lang, settings, family, onClose }) {
  const [to, setTo] = useState(getTarget);
  const { status, error, doc, paragraphs, seen, done, again } = useTranslation({ place, lang, to });
  const listRef = useRef(null);
  const timer = useRef();
  const first = seen?.[0];
  const isReady = first !== undefined && done.has(paragraphs[first].text);

  useLayoutEffect(() => {
    const now = listRef.current?.querySelector('.now');
    if (now) listRef.current.scrollTop = now.offsetTop - 16;
  }, [doc, first, isReady, to]);

  // shows the same paragraph in the book
  function show(paragraph) {
    const range = doc.createRange();
    range.setStart(paragraph.first, 0);
    range.setEnd(paragraph.last, paragraph.last.length);
    view.current?.renderer.scrollToAnchor(range);
    markRange(doc, range);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => markRange(doc, null), 2000);
  }

  const isSeen = (i) => seen && i >= seen[0] && i <= seen[1];
  return (
    <aside className="translation" aria-label={t('Translation of the chapter')}>
      <header>
        <select value={to} aria-label={t('Translation language')} onChange={(e) => { setTo(e.target.value); saveTarget(e.target.value); }}>
          {languageOptions().map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Close translation')} title={t('Close translation')} onClick={onClose}><Icon name="close" size={15} /></button>
      </header>
      {status === 'none' && <p className="translation-note">{t('Download a language and chapters are translated without internet, or add your own key of DeepL, a free one is enough.')} <Link to="/settings?tab=languages">{t('Open the settings')}</Link></p>}
      {status === 'same' && <p className="translation-note">{t('The book is already in this language')}</p>}
      {status === 'ready' && !seen && <p className="translation-note">{t('There is no text on this page')}</p>}
      {error && <p className="translation-note" role="alert">{message(error)} <button type="button" className="btn btn-small" onClick={again}>{t('Try again')}</button></p>}
      {status === 'ready' && (
        <div ref={listRef} className="translation-text" lang={to} style={{ fontSize: `${settings.size}%`, lineHeight: LINES[settings.spacing], fontFamily: family || undefined }}>
          {paragraphs.map((paragraph, i) => {
            const text = done.get(paragraph.text);
            if (!text && (!isSeen(i) || error)) return null;
            const kind = `${isSeen(i) ? 'now' : ''}${paragraph.heading ? ' heading' : ''}`;
            return <p key={i} className={kind} dir="auto" title={t('Show in the book')} onClick={() => show(paragraph)}>{text ?? '…'}</p>;
          })}
        </div>
      )}
    </aside>
  );
}
