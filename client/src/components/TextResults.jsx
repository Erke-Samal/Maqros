// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { findInBooks } from '#api/searchApi.js';
import { t } from '../i18n/index.js';

const MAX_IN_BOOK = 300;

const placeOf = ({ section, marks }) => [section, ...marks.map((mark) => mark.join('-'))].join('.');

// what was found inside the books, under the covers. waiting = books that are not ready for the search yet
export default function TextResults({ query, books, waiting, onFound }) {
  const [found, setFound] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let old = false;
    const timer = setTimeout(async () => { // not after every letter
      try {
        const next = query.length > 1 ? await findInBooks(query) : [];
        if (old) return;
        setFound(next);
        setError('');
        onFound(next.length > 0);
      } catch (err) {
        if (!old) setError(err.message);
      }
    }, 150);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  }, [query, waiting, onFound]);

  async function showAll(bookId) {
    try {
      const [full] = await findInBooks(query, { bookId, limit: MAX_IN_BOOK });
      if (full) setFound((prev) => prev.map((item) => (item.bookId === bookId ? full : item)));
    } catch (err) {
      setError(err.message);
    }
  }

  const list = found.map((item) => ({ ...item, book: books.find((book) => book.id === item.bookId) })).filter((item) => item.book);
  return (
    <section className="in-text" aria-label={t('In the text')}>
      {list.length > 0 && <h2>{t('In the text')}</h2>}
      {error && <p className="muted" role="alert">{error}</p>}
      {waiting > 0 && <p className="muted" role="status">{t('{count} books are still being prepared for the search.', { count: waiting })}</p>}
      {list.map(({ book, count, hits }) => (
        <article key={book.id}>
          <h3>{book.title} {book.author && <span className="muted">{book.author}</span>}</h3>
          {hits.map((hit) => (
            <Link key={placeOf(hit)} to={`/read/${book.id}?hit=${placeOf(hit)}&q=${encodeURIComponent(query)}`}>
              {hit.excerpt.map(({ text, found: isFound }, i) => (isFound ? <mark key={i}>{text}</mark> : text))}
            </Link>
          ))}
          {count > hits.length && hits.length < MAX_IN_BOOK && (
            <button type="button" className="btn btn-flat btn-small" onClick={() => showAll(book.id)}>
              {count > MAX_IN_BOOK ? t('First {shown} of {count} places', { shown: MAX_IN_BOOK, count }) : t('All {count} places', { count })}
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
