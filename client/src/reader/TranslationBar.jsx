// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the chapter in another language, in its own place on the page. this bar is only its buttons
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { locale, message, t } from '../i18n/index.js';
import MissingLanguages from './MissingLanguages.jsx';
import { languageOfText } from './sentences.js';
import { getTarget, languageName, languageOptions, saveTarget } from './translator.js';
import { useBookTranslation } from './useBookTranslation.js';
import { useTranslation } from './useTranslation.js';
import './translation.css';

const QUIET = 600; // ms, the paragraphs after the page are changed together, not one by one

const EXTENT = 'translate-extent';
const EXTENTS = [
  ['only', 'Only this page', 'The next pages stay in the language of the book'],
  ['flow', 'Page by page', 'The next page is ready before you turn to it'],
  ['chapter', 'This chapter', 'To its end, at once'],
  ['to', 'Up to a page', ''],
  ['book', 'The whole book', 'Little by little while you read. What is ready is kept'],
];
const loadExtent = () => {
  const saved = localStorage.getItem(EXTENT);
  return EXTENTS.some(([id]) => id === saved) && !['only', 'to'].includes(saved) ? saved : 'flow'; // these two are about one place
};

// book = useBookView()
export default function TranslationBar({ book, onClose }) {
  const { place, lang, putTranslations, dropTranslations } = book;
  const [to, setTo] = useState(() => getTarget(languageOfText(place?.range?.startContainer.ownerDocument.body.textContent.slice(0, 5000) ?? '', lang)));
  const [original, setOriginal] = useState(false); // the words of the book for a moment
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState(() => ({ extent: loadExtent(), since: 0 }));
  const { extent, since } = chosen;
  const { status, error, isWanted, own, book: bookLang, doc, from, way, paragraphs, seen, done, again } = useTranslation({ place, lang, to, extent, since });
  const pages = place?.count?.total ?? 0;
  const [until, setUntil] = useState(''); // the number in the field
  const [agreed, setAgreed] = useState(''); // DeepL may count the letters of this work
  const [attempt, setAttempt] = useState(0);
  const last = extent === 'to' ? chosen.page : 0;
  const goal = useMemo(() => {
    if (status !== 'ready' || !['to', 'book'].includes(extent) || (extent === 'to' && !last)) return null;
    return { until: last ? book.findPage(last) : null };
  }, [status, extent, last]);
  const work = `${extent} ${last} ${to}`;
  const whole = useBookTranslation({ book, goal, own, from: bookLang, real: from, to, agreed: agreed === work, attempt });

  function choose(next, page) {
    setChosen({ extent: next, since: since + 1, page });
    localStorage.setItem(EXTENT, next);
  }

  const touched = useRef(new Set());
  const drop = useRef();
  drop.current = () => {
    dropTranslations();
    for (const paragraph of touched.current) delete paragraph.shown;
    touched.current.clear();
  };
  useEffect(() => () => drop.current(), [to, original]);

  const onPage = seen ? paragraphs.slice(seen[0], seen[1] + 1).filter(({ text }) => isWanted(text)) : [];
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
    <div className={`auto-bar translation-bar${note || isWaiting || status === 'loading' ? ' stays' : ''}${choosing || whole?.state === 'asks' || whole?.state === 'failed' ? ' stays wide' : ''}${note ? ' has-note' : ''}`} role="group" aria-label={t('Translation of the chapter')}>
      {note && (
        <div className="translation-note" role={error ? 'alert' : 'status'}>
          <p>{note}</p>
          {error && <button type="button" className="btn btn-small" onClick={again}>{t('Try again')}</button>}
          {!error && status === 'none' && way && <MissingLanguages way={way} onReady={again} />}
          {!error && status === 'none' && !way && <Link to="/settings?tab=languages">{t('Open the settings')}</Link>}
        </div>
      )}
      {choosing && status === 'ready' && (
        <div className="translation-extent" role="radiogroup" aria-label={t('How much to translate')}>
          <strong>{t('How much to translate')}</strong>
          {EXTENTS.filter(([id]) => id !== 'to' || pages > 1).map(([id, name, hint]) => (
            <label key={id}>
              <input type="radio" name="translate-extent" checked={extent === id} onClick={() => id === 'only' && choose(id)} onChange={() => choose(id, id === 'to' ? Math.min(pages, place.count.number + 10) : undefined)} />
              <span>
                {t(name)}
                {hint && <small>{t(hint)}</small>}
                {id === 'to' && extent === 'to' && (
                  <span className="translation-until">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={place.count.number}
                      max={pages}
                      aria-label={t('The last page')}
                      value={until || chosen.page || ''}
                      onChange={(e) => setUntil(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      onBlur={() => {
                        const page = Math.round(Number(until));
                        if (page > 0) choose('to', Math.min(pages, Math.max(page, place.count.number)));
                        setUntil('');
                      }}
                    />
                    {t('of {pages}', { pages })}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      )}
      {whole && status === 'ready' && (
        <div className="translation-whole" role="status">
          {whole.state === 'reads' && t('Counting the text…')}
          {whole.state === 'works' && <>{t('Translated: {percent}%', { percent: Math.floor(whole.share * 100) })}<span className="progress"><span style={{ width: `${whole.share * 100}%` }} /></span></>}
          {whole.state === 'done' && <><Icon name="check" size={16} /> {extent === 'book' ? t('The whole book is translated') : t('Translated up to page {page}', { page: last })}</>}
          {whole.state === 'asks' && <>{t('DeepL will get about {count} letters', { count: whole.letters.toLocaleString(locale()) })} <button type="button" className="btn btn-small" onClick={() => setAgreed(work)}>{t('Start')}</button></>}
          {whole.state === 'failed' && <>{message(whole.error)} <button type="button" className="btn btn-small" onClick={() => setAttempt(attempt + 1)}>{t('Try again')}</button></>}
        </div>
      )}
      <div className="translation-row">
        {(isWaiting || status === 'loading') ? <span className="spinner" role="status" aria-label={t('Translating…')} /> : <Icon name="translate" size={16} />}
        <select value={to} aria-label={t('Translation language')} onChange={(e) => { setTo(e.target.value); saveTarget(e.target.value); }}>
          {languageOptions().map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        {status === 'ready' && <button type="button" aria-pressed={original} onClick={() => setOriginal(!original)}>{t('Original')}</button>}
        {status === 'ready' && <button type="button" aria-expanded={choosing} aria-label={t('How much to translate')} title={t('How much to translate')} onClick={() => setChoosing(!choosing)}><Icon name={choosing ? 'check' : 'gear'} size={16} /></button>}
        <button type="button" aria-label={t('Close translation')} title={t('Close translation')} onClick={onClose}><Icon name="close" size={16} /></button>
      </div>
    </div>
  );
}
