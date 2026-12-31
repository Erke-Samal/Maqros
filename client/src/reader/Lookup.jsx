// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { lookUp } from '#api/dictionaryApi.js';
import { createWord } from '#api/wordsApi.js';
import { isApp, openUrl, translateInApp } from '#api/platform.js';
import Icon from '../components/Icon.jsx';
import { useApp } from '../context/AppContext.js';
import { message, t } from '../i18n/index.js';
import useLeave from '../utils/useLeave.js';
import MissingLanguages from './MissingLanguages.jsx';
import { languageOf, languageOfText } from './sentences.js';
import { canSpeak, silence, speak } from './speech.js';
import { getTarget, googleUrl, languageName, languageOptions, saveTarget, translate } from './translator.js';
import './lookup.css';

// small card next to the selected text: translation, saving the word, pronunciation
// what = { quote, sentence, paragraph, lang, position, x, y, below }
export default function Lookup({ what, ebookId, onClose }) {
  const { toast } = useApp();
  const box = useRef(null);
  useLeave(box);
  const [from, setFrom] = useState(''); // '' = found out by the text
  const [to, setTo] = useState(() => getTarget(languageOfText(what.sentence || what.quote, what.lang)));
  const [attempt, setAttempt] = useState(0);
  const [whole, setWhole] = useState(false); // the whole paragraph instead of the selected words
  const [state, setState] = useState({ status: 'loading' });
  const [own, setOwn] = useState(''); // my own translation of a word
  const typed = useRef(false); // what the reader wrote is not replaced by an answer that comes later
  const [articles, setArticles] = useState([]); // from the dictionaries on this device
  const [saved, setSaved] = useState(false);

  const text = whole ? what.paragraph : what.quote;
  const isWord = !whole && what.quote.length <= 100 && what.quote.split(/\s+/).length <= 5;

  useEffect(() => {
    let old = false; // the answer for the previous language can come later than the new one
    setState({ status: 'loading' });
    translate({ text, context: what.sentence, bookLang: what.lang, from, to, onProgress: (part) => !old && setState({ status: 'loading', part }) })
      .then((result) => {
        if (old) return;
        setState({ status: result.same ? 'same' : result.text === undefined ? 'none' : 'ready', ...result });
        if (!typed.current) setOwn(result.text ?? '');
      })
      .catch((err) => !old && setState({ status: 'error', error: err.message }));
    return () => { old = true; };
  }, [text, from, to, what, attempt]);

  useEffect(() => {
    let old = false;
    setArticles([]);
    if (isWord) lookUp(what.quote, what.lang).then((found) => !old && setArticles(found), () => {});
    return () => { old = true; };
  }, [isWord, what]);

  useEffect(() => () => canSpeak && silence(), []);

  useEffect(() => { typed.current = false; }, [what]);

  const lang = from || state.lang || what.lang;

  async function save(e) {
    e.preventDefault();
    const { quote, sentence, position } = what;
    try {
      await createWord({ word: quote.replace(/^[\s.,;:!?"“”«»()]+|[\s.,;:!?"“”«»()]+$/g, ''), lang, translation: own, sentence, position, ebookId });
      setSaved(true);
    } catch (err) {
      if (err.status === 409) setSaved(true);
      toast(err.message);
    }
  }

  // the window of Google Translate lies over the book, the words are already in it. without the program it is a page in the browser
  async function openGoogle(e) {
    if (!isApp) return;
    e.preventDefault();
    const { href } = e.currentTarget;
    try {
      if (!(await translateInApp(text).catch(() => false))) await openUrl(href);
    } catch (err) {
      toast(message(err.message));
    }
  }

  function changeTo(code) {
    setTo(code);
    saveTarget(code);
  }
  // the text is in the language into which it was translated
  function swap() {
    setFrom(to);
    changeTo(lang);
  }

  function listen() {
    speak(text.slice(0, 5000), languageOf(text, lang)).catch((err) => toast(err.message));
  }

  const left = Math.min(Math.max(what.x, 176), window.innerWidth - 176);
  // under the text if the text is in the upper half of the screen, otherwise over it
  const place = what.y < window.innerHeight / 2 ? { top: what.below + 10 } : { bottom: window.innerHeight - what.y + 10 };

  return (
    <section ref={box} className="lookup" style={{ left, ...place }} aria-label={t('Translation')}>
      <header>
        <strong>{whole ? t('Paragraph') : what.quote.length > 60 ? `${what.quote.slice(0, 60)}…` : what.quote}</strong>
        {canSpeak && <button type="button" className="btn btn-flat btn-small" onClick={listen}>{t('Listen')}</button>}
        <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Close translation')} onClick={onClose}><Icon name="close" size={15} /></button>
      </header>

      <div className="lookup-languages">
        <select value={from} aria-label={t('From which language')} onChange={(e) => setFrom(e.target.value)}>
          <option value="">{lang ? t('{language} (found)', { language: languageName(state.lang || what.lang || lang) }) : t('Find the language')}</option>
          {languageOptions().map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Swap the languages')} title={t('Swap the languages')} disabled={!lang || lang === to} onClick={swap}><Icon name="swap" size={16} /></button>
        <select value={to} aria-label={t('Translation language')} onChange={(e) => changeTo(e.target.value)}>
          {languageOptions().map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </div>

      {articles.length > 0 && (
        <div className="lookup-articles" aria-label={t('Dictionaries')}>
          {articles.map((article, i) => (
            <article key={i} dir="auto">
              <b>{article.word}</b>
              <p>{article.text}</p>
              {article.dictionary !== articles[i + 1]?.dictionary && <small className="muted">{article.dictionary}</small>}
            </article>
          ))}
        </div>
      )}

      <div className="lookup-text" aria-live="polite">
        {state.status === 'loading' && <p className="muted">{state.part > 0 && state.part < 1 ? t('Loading the language, only once: {percent}%', { percent: Math.round(state.part * 100) }) : t('Translating…')}</p>}
        {state.status === 'error' && <p className="error">{state.error}</p>}
        {state.status === 'ready' && <p>{state.text}</p>}
        {state.status === 'same' && <p className="muted">{t('The text is already in this language, choose another one')}</p>}
        {state.status === 'none' && <p className="muted">{state.way ? t('{from} → {to} is not on this device yet', { from: languageName(lang), to: languageName(to) }) : t('There is no translator for this language on this device. DeepL with your own key may know it')}</p>}
        {state.status === 'none' && state.way && <MissingLanguages key={state.way.map(({ id }) => id).join()} way={state.way} onReady={() => setAttempt((n) => n + 1)} />}
      </div>

      <div className="lookup-row">
        <a className="btn btn-flat btn-small" href={googleUrl(text, to, from)} target="_blank" rel="noopener noreferrer" onClick={openGoogle}><Icon name="translate" size={15} /> Google</a>
        {what.paragraph && what.paragraph !== what.quote && (
          <button type="button" className="btn btn-flat btn-small" onClick={() => setWhole(!whole)}>{whole ? t('Only my words') : t('Whole paragraph')}</button>
        )}
      </div>

      {isWord && (
        <form className="lookup-row" onSubmit={save}>
          <input value={own} maxLength={500} onChange={(e) => { typed.current = Boolean(e.target.value); setOwn(e.target.value); }} placeholder={t('Translation')} aria-label={t('Translation to save')} disabled={saved} />
          <button type="submit" className="btn btn-primary btn-small" disabled={saved || (state.status === 'loading' && !own.trim())}>{saved ? t('Saved') : t('Save word')}</button>
        </form>
      )}
    </section>
  );
}
