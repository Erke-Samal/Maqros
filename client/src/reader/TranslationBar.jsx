// SPDX-License-Identifier: AGPL-3.0-or-later
// the chapter in another language, in its own place on the page. this bar is only its buttons
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { message, t } from '../i18n/index.js';
import MissingLanguages from './MissingLanguages.jsx';
import { languageOfText } from './sentences.js';
import { getTarget, languageName, languageOptions, saveTarget } from './translator.js';
import { useTranslation } from './useTranslation.js';
import './translation.css';

const QUIET = 600; // ms, the paragraphs after the page are changed together, not one by one

// book = useBookView()
export default function TranslationBar({ book, onClose }) {
  const { place, lang, putTranslations, dropTranslations } = book;
  const [to, setTo] = useState(() => getTarget(languageOfText(place?.range?.startContainer.ownerDocument.body.textContent.slice(0, 5000) ?? '', lang)));
  const [original, setOriginal] = useState(false); // the words of the book for a moment
  const { status, error, doc, from, way, paragraphs, seen, done, again } = useTranslation({ place, lang, to });
  const touched = useRef(new Set());
  const drop = useRef();
  drop.current = () => {
    dropTranslations();
    for (const paragraph of touched.current) delete paragraph.shown;
    touched.current.clear();
  };
  useEffect(() => () => drop.current(), [to, original]);

  const onPage = seen ? paragraphs.slice(seen[0], seen[1] + 1) : [];
  const isWaiting = status === 'ready' && !original && onPage.some(({ text }) => !done.has(text));
  const put = useRef();
  put.current = (some, softly) => {
    const pairs = some.filter((one) => !one.shown && done.has(one.text)).map((one) => [one, done.get(one.text)]);
    if (!pairs.length) return;
    for (const [one] of pairs) touched.current.add(one);
    putTranslations(doc, pairs, to, softly);
  };
  useEffect(() => { // the whole page at once
    if (status === 'ready' && !original && onPage.length && !isWaiting) put.current(onPage, true);
  });
  useEffect(() => {
    if (status !== 'ready' || original || isWaiting || !seen) return;
    const timer = setTimeout(() => put.current(paragraphs, false), QUIET);
    return () => clearTimeout(timer);
  }, [status, original, isWaiting, seen, paragraphs, done.size]);

  const note = error ? message(error)
    : status === 'same' ? t('The book is already in this language')
      : status === 'none' ? (way ? t('{from} → {to} is not on this device yet', { from: languageName(from), to: languageName(to) }) : t('There is no translator for this language on this device. DeepL with your own key may know it'))
        : status === 'ready' && !seen ? t('There is no text on this page') : '';
  return (
    <div className={`auto-bar translation-bar${note || isWaiting || status === 'loading' ? ' stays' : ''}${note ? ' has-note' : ''}`} role="group" aria-label={t('Translation of the chapter')}>
      {note && (
        <div className="translation-note" role={error ? 'alert' : 'status'}>
          <p>{note}</p>
          {error && <button type="button" className="btn btn-small" onClick={again}>{t('Try again')}</button>}
          {!error && status === 'none' && way && <MissingLanguages way={way} onReady={again} />}
          {!error && status === 'none' && !way && <Link to="/settings?tab=languages">{t('Open the settings')}</Link>}
        </div>
      )}
      <div className="translation-row">
        {(isWaiting || status === 'loading') ? <span className="spinner" role="status" aria-label={t('Translating…')} /> : <Icon name="translate" size={16} />}
        <select value={to} aria-label={t('Translation language')} onChange={(e) => { setTo(e.target.value); saveTarget(e.target.value); }}>
          {languageOptions().map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        {status === 'ready' && <button type="button" aria-pressed={original} onClick={() => setOriginal(!original)}>{t('Original')}</button>}
        <button type="button" aria-label={t('Close translation')} title={t('Close translation')} onClick={onClose}><Icon name="close" size={16} /></button>
      </div>
    </div>
  );
}
