import { useEffect, useState } from 'react';
import { lookUp } from '#api/dictionaryApi.js';
import { createWord } from '#api/wordsApi.js';
import { isApp, openUrl } from '#api/platform.js';
import Icon from '../components/Icon.jsx';
import { useApp } from '../context/AppContext.js';
import { getTarget, googleUrl, languageName, languageOptions, saveTarget, translate } from './translator.js';
import './lookup.css';

const canSpeak = 'speechSynthesis' in window;

// small card next to the selected text: translation, saving the word, pronunciation
// what = { quote, sentence, paragraph, lang, position, x, y, below }
export default function Lookup({ what, ebookId, onClose }) {
  const { toast } = useApp();
  const [to, setTo] = useState(getTarget);
  const [whole, setWhole] = useState(false); // the whole paragraph instead of the selected words
  const [state, setState] = useState({ status: 'loading' });
  const [own, setOwn] = useState(''); // my own translation of a word
  const [articles, setArticles] = useState([]); // from the dictionaries on this computer
  const [saved, setSaved] = useState(false);

  const text = whole ? what.paragraph : what.quote;
  const isWord = !whole && what.quote.length <= 100 && what.quote.split(/\s+/).length <= 5;

  useEffect(() => {
    let old = false; // the answer for the previous language can come later than the new one
    setState({ status: 'loading' });
    translate({ text, context: what.sentence, bookLang: what.lang, to, onProgress: (part) => !old && setState({ status: 'loading', part }) })
      .then((result) => {
        if (old) return;
        setState(result ? { status: 'ready', ...result } : { status: 'none' });
        setOwn(result?.text ?? '');
      })
      .catch((err) => !old && setState({ status: 'error', error: err.message }));
    return () => { old = true; };
  }, [text, to, what]);

  useEffect(() => {
    let old = false;
    setArticles([]);
    if (isWord) lookUp(what.quote, what.lang).then((found) => !old && setArticles(found), () => {});
    return () => { old = true; };
  }, [isWord, what]);

  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const lang = state.lang || what.lang;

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

  // the window of the app has no tabs, the link goes to the browser
  function openOutside(e) {
    if (!isApp) return;
    e.preventDefault();
    openUrl(e.currentTarget.href).catch((err) => toast(err.message));
  }

  function speak() {
    const speech = new SpeechSynthesisUtterance(text);
    if (lang) speech.lang = lang;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  }

  const left = Math.min(Math.max(what.x, 176), window.innerWidth - 176);
  // under the text if the text is in the upper half of the screen, otherwise over it
  const place = what.y < window.innerHeight / 2 ? { top: what.below + 10 } : { bottom: window.innerHeight - what.y + 10 };

  return (
    <section className="lookup" style={{ left, ...place }} aria-label="Translation">
      <header>
        <strong>{whole ? 'Paragraph' : what.quote.length > 60 ? `${what.quote.slice(0, 60)}…` : what.quote}</strong>
        {canSpeak && <button type="button" className="btn btn-flat btn-small" onClick={speak}>Listen</button>}
        <button type="button" className="btn btn-flat btn-icon btn-small" aria-label="Close translation" onClick={onClose}><Icon name="close" size={15} /></button>
      </header>

      {articles.length > 0 && (
        <div className="lookup-articles" aria-label="Dictionaries">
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
        {state.status === 'loading' && <p className="muted">{state.part > 0 && state.part < 1 ? `Loading the language, only once: ${Math.round(state.part * 100)}%` : 'Translating…'}</p>}
        {state.status === 'error' && <p className="form-error">{state.error}</p>}
        {state.status === 'ready' && <p>{state.text}</p>}
        {(state.status === 'none' || state.status === 'error') && (
          <a href={googleUrl(text, to)} target="_blank" rel="noopener noreferrer" onClick={openOutside}>Open in Google Translate</a>
        )}
      </div>

      <div className="lookup-row">
        <label>
          {lang ? `${languageName(lang)} to` : 'To'}
          <select value={to} onChange={(e) => { setTo(e.target.value); saveTarget(e.target.value); }}>
            {languageOptions.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
        {what.paragraph && what.paragraph !== what.quote && (
          <button type="button" className="btn btn-flat btn-small" onClick={() => setWhole(!whole)}>{whole ? 'Only my words' : 'Whole paragraph'}</button>
        )}
      </div>

      {isWord && (
        <form className="lookup-row" onSubmit={save}>
          <input value={own} maxLength={500} onChange={(e) => setOwn(e.target.value)} placeholder="Translation" aria-label="Translation to save" disabled={saved} />
          <button type="submit" className="btn btn-primary btn-small" disabled={saved || state.status === 'loading'}>{saved ? 'Saved' : 'Save word'}</button>
        </form>
      )}
    </section>
  );
}
