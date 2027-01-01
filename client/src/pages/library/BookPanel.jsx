// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the catalog: what is known about the chosen book, beside the list
import { Link } from 'react-router-dom';
import { EbookCover } from '../../components/BookCover.jsx';
import Icon from '../../components/Icon.jsx';
import { locale, t } from '../../i18n/index.js';
import { FORMATS } from '../../utils/bookFiles.js';
import { CATEGORIES, categoriesOf, languageCode, languageName } from '../../utils/categories.js';
import { openLabel, openName, readText } from '../../utils/audioBook.js';
import { formatDate } from '../../utils/format.js';
import { seriesLabel } from '../../utils/shelves.js';
import { Bar } from './parts.jsx';

export default function BookPanel({ book, onOpen, onMenu, onFavorite }) {
  const about = `/book/${book.id}`;
  const code = languageCode(book.language);
  const facts = [
    [t('Series'), book.series && seriesLabel(book)],
    [t('Categories'), categoriesOf(book).map((key) => t(CATEGORIES[key])).join(', ')],
    [t('Shelves'), book.shelves?.join(', ')],
    [t('Language'), code && languageName(code, locale())],
    [t('Format'), FORMATS[book.format]],
    [t('Size'), t('{size} MB', { size: (book.sizeBytes / 1024 / 1024).toFixed(1) })],
    [t('Added'), formatDate(book.createdAt)],
  ].filter(([, value]) => value);
  return (
    <aside className="book-panel now-book" aria-label={t('About the book')}>
      <Link to={`/read/${book.id}`} className="now-cover opens-book" aria-label={openLabel(book)} title={openName(book)}><EbookCover book={book} /><span><Icon name="play" size={20} filled /></span></Link>
      <h2><Link to={about} onClick={(e) => onOpen(e, about)}>{book.title}</Link></h2>
      {book.author && <span className="muted">{book.author}</span>}
      {book.finished ? <span className="book-done"><Icon name="check" size={14} /> {t('Read to the end')}</span>
        : book.position && <div className="book-progress"><Bar book={book} />{readText(book)}</div>}
      <div className="book-panel-actions">
        <button type="button" className={`btn btn-flat btn-icon${book.favorite ? ' on' : ''}`} aria-pressed={book.favorite} aria-label={t('Favorite: {title}', book)} title={t('Favorite')} onClick={() => onFavorite(book)}><Icon name="star" size={18} filled={book.favorite} /></button>
        <button type="button" className="btn btn-flat btn-icon" aria-haspopup="dialog" aria-label={t('Actions: {title}', book)} title={t('More')} onClick={() => onMenu(book)}><Icon name="more" size={18} /></button>
      </div>
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </aside>
  );
}
