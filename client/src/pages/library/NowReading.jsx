// SPDX-License-Identifier: AGPL-3.0-or-later
// the calm library: the books that are being read stand on top, the last one is the biggest
import { Link } from 'react-router-dom';
import { EbookCover } from '../../components/BookCover.jsx';
import { t } from '../../i18n/index.js';
import { placeOf } from '../../utils/lastPlace.js';
import { Bar, percentOf, placeText } from './parts.jsx';

export default function NowReading({ books, onOpen }) {
  return (
    <div className="now">
      {books.slice(0, 3).map((book, i) => {
        const about = `/book/${book.id}`;
        const chapter = !i && placeOf(book.id).chapter;
        return (
          <article key={book.id} className={`now-book${i ? '' : ' now-first'}`}>
            <Link to={`/read/${book.id}`} className="now-cover" aria-label={t('Read “{title}”', book)}><EbookCover book={book} /></Link>
            <div className="now-info">
              <Link to={about} className="now-title" onClick={(e) => onOpen(e, about)}>{book.title}</Link>
              {!i && book.author && <span className="muted">{book.author}</span>}
              {chapter && <span className="now-chapter">{chapter}</span>}
              <span className="muted">{i ? percentOf(book) : placeText(book)}</span>
              <Bar book={book} />
              {!i && <Link to={`/read/${book.id}`} className="btn btn-primary">{t('Read on')}</Link>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
