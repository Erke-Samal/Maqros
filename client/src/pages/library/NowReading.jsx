// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the calm library: the books that are being read stand on top, the last one is the biggest
import { Link } from 'react-router-dom';
import { EbookCover } from '../../components/BookCover.jsx';
import { openLabel, readText } from '../../utils/audioBook.js';
import { placeOf } from '../../utils/lastPlace.js';
import { Bar, placeText } from './parts.jsx';

export default function NowReading({ books, onOpen }) {
  return (
    <div className="now">
      {books.slice(0, 3).map((book, i) => {
        const about = `/book/${book.id}`;
        const chapter = !i && placeOf(book).chapter;
        return (
          <article key={book.id} data-book={book.id} className={`now-book${i ? '' : ' now-first'}`}>
            <Link to={`/read/${book.id}`} className="now-cover" aria-label={openLabel(book)}><EbookCover book={book} /></Link>
            <div className="now-info">
              <Link to={about} className="now-title" onClick={(e) => onOpen(e, about)}>{book.title}</Link>
              {!i && book.author && <span className="muted">{book.author}</span>}
              {chapter && <span className="now-chapter">{chapter}</span>}
              <span className="muted">{i ? readText(book) : placeText(book)}</span>
              <Bar book={book} />
            </div>
          </article>
        );
      })}
    </div>
  );
}
