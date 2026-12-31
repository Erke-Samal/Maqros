// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { lookUp } from '#api/dictionaryApi.js';
import { pictureUrl } from '#api/libraryApi.js';
import { answerNote, answerWord, getNoteReview, getReview } from '#api/reviewApi.js';
import EmptyState from '../components/EmptyState.jsx';
import FetchState from '../components/FetchState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import Sentence from '../components/Sentence.jsx';
import { useApp } from '../context/AppContext.js';
import './words.css';
import { t } from '../i18n/index.js';
import { isComputer } from '../utils/device.js';

const ANSWERS = ['Again', 'Hard', 'Good', 'Easy'];

function when(days) {
  if (days === 0) return t('today');
  if (days < 60) return t('{number} d', { number: days });
  return days < 730 ? t('{number} mo', { number: Math.round(days / 30.4) }) : t('{number} y', { number: (days / 365).toFixed(1) });
}

export default function ReviewPage() {
  const { toast } = useApp();
  const [cards, setCards] = useState([]); // the first one is on the screen
  const [open, setOpen] = useState(false); // the answer is shown
  const [article, setArticle] = useState(null); // from a dictionary, for a word without my translation
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const busy = useRef(false);

  const load = useCallback(async () => {
    try {
      setCards([...await getReview(), ...await getNoteReview()]);
      setStatus('ready');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const card = cards[0];
  const word = card?.word;
  const note = card?.note; // a card is a word or a note with a question
  const id = (word ?? note)?.id;
  useEffect(() => {
    let old = false;
    setArticle(null);
    if (word && !word.translation) lookUp(word.word, word.lang).then(([first]) => !old && setArticle(first ?? null), () => {});
    return () => { old = true; };
  }, [word]);

  const answer = useCallback(async (rating) => {
    if (busy.current) return; // two fast presses are one answer
    busy.current = true;
    try {
      const again = await (word ? answerWord : answerNote)(id, rating);
      setOpen(false);
      setCards(([, ...rest]) => (again ? [...rest, again] : rest));
    } catch (err) {
      toast(err.message);
    }
    busy.current = false;
  }, [word, id, toast]);

  useEffect(() => {
    if (!id) return undefined;
    function onKey(e) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('a, input')) return;
      const rating = open ? ['1', '2', '3', '4'].indexOf(e.key) + 1 || (e.key === ' ' || e.key === 'Enter' ? 3 : 0) : 0;
      if (rating) answer(rating);
      else if (!open && (e.key === ' ' || e.key === 'Enter')) setOpen(true);
      else return;
      e.preventDefault(); // or the button with the focus is pressed too
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id, open, answer]);

  return (
    <section>
      <PageHeader title={t('Review')} count={cards.length || undefined}>
        <Link className="btn" to="/words">{t('All words')}</Link>
        <Link className="btn" to="/notes">{t('Notes')}</Link>
      </PageHeader>

      {status !== 'ready' && <FetchState status={status} error={error} onRetry={load} what="your words" />}
      {status === 'ready' && !card && <EmptyState drawing="done" title={t('Done for today')} text={t('Your saved words and the notes with a question come here. Each one comes back just before you forget it.')} />}

      {card && (
        <article className="review" key={`${id} ${cards.length}`}>
          {word ? <h2 lang={word.lang || undefined} dir="auto">{word.word}</h2> : <h2 className="review-question" dir="auto">{note.question}</h2>}
          {word?.sentence && <p className="review-sentence" lang={word.lang || undefined} dir="auto"><Sentence text={word.sentence} word={word.word} /></p>}
          {open && note && (
            <div className="review-answer" aria-live="polite">
              {note.hasPicture && <img className="note-picture" src={pictureUrl(note.id)} alt={t('Cut out of the page')} />}
              {note.quote && <blockquote>{note.quote}</blockquote>}
              {note.text && <p dir="auto">{note.text}</p>}
              {note.ebookId && note.position && <Link to={`/read/${note.ebookId}?at=${encodeURIComponent(note.position)}`}>{note.bookTitle}</Link>}
            </div>
          )}
          {open && word && (
            <div className="review-answer" aria-live="polite">
              {word.translation || article ? <p dir="auto">{word.translation || article.text}</p> : <p className="muted">{t('No translation yet')}</p>}
              {word.ebookId && word.position && <Link to={`/read/${word.ebookId}?at=${encodeURIComponent(word.position)}`}>{word.bookTitle}</Link>}
            </div>
          )}
          <p className="muted review-hint">{open ? t('How well did you remember it? The better, the later it comes back.') : t('Remember the answer first, then look')}</p>
          <div className="review-buttons">
            {open
              ? ANSWERS.map((name, i) => (
                <button key={name} type="button" className={i === 2 ? 'btn btn-primary' : 'btn'} title={isComputer ? `${t(name)}: ${i + 1}` : undefined} onClick={() => answer(i + 1)}>
                  {t(name)} <small>{when(card.days[i])}</small>
                </button>
              ))
              : <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>{t('Show the answer')}</button>}
          </div>
        </article>
      )}
    </section>
  );
}
