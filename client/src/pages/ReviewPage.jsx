// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { lookUp } from '#api/dictionaryApi.js';
import { answerWord, getReview } from '#api/reviewApi.js';
import EmptyState from '../components/EmptyState.jsx';
import FetchState from '../components/FetchState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import Sentence from '../components/Sentence.jsx';
import { useApp } from '../context/AppContext.js';
import './words.css';

const ANSWERS = ['Again', 'Hard', 'Good', 'Easy'];

function when(days) {
  if (days === 0) return 'today';
  if (days < 60) return `${days} d`;
  return days < 730 ? `${Math.round(days / 30.4)} mo` : `${(days / 365).toFixed(1)} y`;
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
      setCards(await getReview());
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
      const again = await answerWord(word.id, rating);
      setOpen(false);
      setCards(([, ...rest]) => (again ? [...rest, again] : rest));
    } catch (err) {
      toast(err.message);
    }
    busy.current = false;
  }, [word, toast]);

  useEffect(() => {
    if (!word) return undefined;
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
  }, [word, open, answer]);

  return (
    <section>
      <PageHeader title="Review" count={cards.length || undefined}>
        <Link className="btn" to="/words">All words</Link>
      </PageHeader>

      {status !== 'ready' && <FetchState status={status} error={error} onRetry={load} what="your words" />}
      {status === 'ready' && !card && <EmptyState icon="check" title="Done for today" text="The words come back just before you forget them." />}

      {card && (
        <article className="review" key={`${word.id} ${cards.length}`}>
          <h2 lang={word.lang || undefined} dir="auto">{word.word}</h2>
          {word.sentence && <p className="review-sentence" lang={word.lang || undefined} dir="auto"><Sentence text={word.sentence} word={word.word} /></p>}
          {open && (
            <div className="review-answer" aria-live="polite">
              {word.translation || article ? <p dir="auto">{word.translation || article.text}</p> : <p className="muted">No translation yet</p>}
              {word.ebookId && word.position && <Link to={`/read/${word.ebookId}?at=${encodeURIComponent(word.position)}`}>{word.bookTitle}</Link>}
            </div>
          )}
          <div className="review-buttons">
            {open
              ? ANSWERS.map((name, i) => (
                <button key={name} type="button" className={i === 2 ? 'btn btn-primary' : 'btn'} title={`${name}: ${i + 1}`} onClick={() => answer(i + 1)}>
                  {name} <small>{when(card.days[i])}</small>
                </button>
              ))
              : <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>Show the answer</button>}
          </div>
        </article>
      )}
    </section>
  );
}
