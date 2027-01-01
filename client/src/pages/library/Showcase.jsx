// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the first page of the showcase: big cards of the books that are being read, under them rows of covers and the whole library
import { Link } from 'react-router-dom';
import { CoverTint, EbookCover } from '../../components/BookCover.jsx';
import Icon from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { openLabel } from '../../utils/audioBook.js';
import { softly } from '../../utils/coverTitle.js';
import { placeOf } from '../../utils/lastPlace.js';
import { isReading, isUnread } from '../../utils/reading.js';
import { nextInSeries, seriesLabel } from '../../utils/shelves.js';
import { Bar, placeText } from './parts.jsx';

const MOST_CARDS = 8;
const MOST_IN_ROW = 14;
const MOST_ON_WALL = 60; // the first page stays quick with thousands of books

// under a cover, like on the usual shelf: the cover opens the book, the title tells about it
function Names({ book, onOpen }) {
  const about = `/book/${book.id}`;
  return (
    <Link to={about} className="book-info" onClick={(e) => onOpen(e, about)}>
      <span className="book-title">{softly(book.title)}</span>
      <span className="book-author">{book.author}</span>
    </Link>
  );
}

function Row({ title, books, more, onOpen }) {
  if (!books.length) return null;
  return (
    <section className="case-row">
      <h2>{title}</h2>
      <ul>
        {books.slice(0, MOST_IN_ROW).map((book) => (
          <li key={book.id} data-book={book.id}>
            <Link to={`/read/${book.id}`} className="book-link" aria-label={openLabel(book)} title={book.title}>
              <span className="cover-place"><EbookCover book={book} /></span>
            </Link>
            {onOpen && <Names book={book} onOpen={onOpen} />}
            {more?.(book) && <span className="muted">{more(book)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// sorted = the same books in the order of the shelf
export default function Showcase({ books, sorted, withNames, onOpen }) {
  const names = withNames ? { onOpen } : {};
  const now = books.filter(isReading).slice(0, MOST_CARDS);
  const added = books.filter(isUnread).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="showcase">
      {now.length > 0 && (
        <div className="case-cards" role="group" aria-label={t('Reading now')}>
          {now.map((book) => {
            const about = `/book/${book.id}`;
            const { chapter } = placeOf(book);
            return (
              <article key={book.id} data-book={book.id} className="now-book case-card">
                <CoverTint book={book} />
                <Link to={`/read/${book.id}`} className="now-cover" aria-label={openLabel(book)}><EbookCover book={book} /></Link>
                <div className="now-info">
                  <Link to={about} className="now-title" onClick={(e) => onOpen(e, about)}>{book.title}</Link>
                  <span className="case-author">{book.author}</span>
                  {chapter && <span className="now-chapter">{chapter}</span>}
                  <span className="case-place">{placeText(book)}</span>
                  <Bar book={book} />
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Row title={t('Next in the series')} books={nextInSeries(books)} more={seriesLabel} {...names} />
      {/* a few books are all seen below */}
      {books.length > MOST_IN_ROW && <Row title={t('Newest here')} books={added} {...names} />}
      <Row title={t('Favorites')} books={books.filter((book) => book.favorite)} {...names} />
      <section className="case-all">
        <h2><Link to="/library/all">{t('All books')} <span className="muted">{books.length}</span> <Icon name="next" size={18} /></Link></h2>
        <ul className={`shelf-grid covers-medium${withNames ? '' : ' without-names'}`}>
          {sorted.slice(0, MOST_ON_WALL).map((book) => (
            <li key={book.id} data-book={book.id}>
              <Link to={`/read/${book.id}`} className="book-link" aria-label={openLabel(book)} title={book.title}>
                <span className="cover-place"><EbookCover book={book} /></span>
              </Link>
              {withNames && <Names book={book} onOpen={onOpen} />}
            </li>
          ))}
        </ul>
        {books.length > MOST_ON_WALL && <Link to="/library/all" className="btn">{t('Show all books')}</Link>}
      </section>
    </div>
  );
}
