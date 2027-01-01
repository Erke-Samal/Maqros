// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one book: what it is about, how much is read and what I wrote in it
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { howLong, inTrash } from '../utils/trash.js';
import { lastLibrary } from '../utils/goBack.js';
import { onSync } from '#api/folderApi.js';
import { deleteEbook, getAbout, getEbooks, getNotes, hasTrash, restoreEbook, updateEbook } from '#api/libraryApi.js';
import { getStats } from '#api/statsApi.js';
import { CoverTint, EbookCover } from '../components/BookCover.jsx';
import EditBookDialog from '../components/EditBookDialog.jsx';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import NoteCard from '../components/NoteCard.jsx';
import NoteGrid from '../components/NoteGrid.jsx';
import ThoughtForm from '../components/ThoughtForm.jsx';
import { useApp } from '../context/AppContext.js';
import { locale, message, t } from '../i18n/index.js';
import { FORMATS, formatSize } from '../utils/bookFiles.js';
import { secondsOf } from '../utils/bookFacts.js';
import { CATEGORIES, categoriesOf, languageCode, languageName } from '../utils/categories.js';
import { isAudio, leftText, openLabel, openName } from '../utils/audioBook.js';
import { formatDate, formatTime } from '../utils/format.js';
import { placeOf } from '../utils/lastPlace.js';
import { onRestored, withoutTrash } from '../utils/noteTrash.js';
import { seriesLabel } from '../utils/shelves.js';
import { useKept } from '../utils/kept.js';
import usePullDown from '../utils/usePullDown.js';
import './book.css';

const FEW = 6; // notes at first
const LONG = 600; // letters, a longer description is folded

const Fact = ({ name, children }) => (children ? <div><dt>{name}</dt><dd>{children}</dd></div> : null);

function About({ text }) {
  const [whole, setWhole] = useState(false);
  const long = text.length > LONG;
  return (
    <section>
      <h2>{t('Description')}</h2>
      <p className={`book-about${long && !whole ? ' folded' : ''}`}>{text}</p>
      {long && <button type="button" className="btn btn-flat btn-small" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? t('Less') : t('The whole text')}</button>}
    </section>
  );
}

export default function BookPage() {
  const { ebookId } = useParams();
  const pull = usePullDown();
  const navigate = useNavigate();
  const { toast, confirm, onBooks } = useApp();
  const [books, setBooks] = useKept('ebooks', []);
  const [about, setAbout] = useKept(`about ${ebookId}`, '');
  const [notes, setNotes] = useKept(`notes ${ebookId}`, []);
  const [seconds, setSeconds] = useKept(`seconds ${ebookId}`, 0);
  const [status, setStatus] = useKept('ebooks-status', 'loading');
  const [drawn, setDrawn] = useKept(`drawn ${ebookId}`, false); // everything is here: the page comes whole, not in pieces
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await getEbooks();
      setBooks(list);
      onBooks(list);
      setStatus('ready');
      // the rest can come later or not at all, the book is already here
      const slow = setTimeout(() => setDrawn(true), 250);
      await Promise.all([
        getAbout(ebookId).then((text) => setAbout(text ?? ''), () => {}),
        getNotes(ebookId).then((found) => setNotes(withoutTrash(found)), (err) => toast(err.message)),
        getStats().then((stats) => setSeconds(secondsOf(stats, ebookId)), () => {}),
      ]);
      clearTimeout(slow);
      setDrawn(true);
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }, [ebookId, onBooks, toast, setBooks, setAbout, setNotes, setSeconds, setStatus, setDrawn]);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);
  useEffect(() => onRestored(load), [load]);

  const book = books.find((one) => String(one.id) === ebookId);
  if (status !== 'ready') return <section><FetchState status={status} error={error} onRetry={load} what="your library" /></section>;
  if (book && !drawn) return <section className="book-page" aria-busy="true" />;
  if (!book) {
    return (
      <section className="empty">
        <h1>{t('This book is not here any more')}</h1>
        <Link to="/library" className="btn btn-primary">{t('To the library')}</Link>
      </section>
    );
  }

  const place = placeOf(book);
  const percent = `${Math.round(book.progress * 100)}%`;
  const { finished } = book;
  const categories = categoriesOf(book).map((key) => t(CATEGORIES[key]));
  const language = languageCode(book.language);

  async function mark(change) {
    try {
      const saved = await updateEbook(book.id, change);
      setBooks((prev) => prev.map((one) => (one.id === saved.id ? saved : one)));
    } catch (err) {
      toast(err.message);
    }
  }

  const askToDelete = () => confirm({
    title: t('Delete this book?'),
    text: hasTrash
      ? `${t('“{title}” goes to the trash with its bookmarks, comments and thoughts.', book)} ${howLong()}`
      : t('“{title}” and all its bookmarks, comments and thoughts will be deleted.', book),
    action: t('Delete'),
    onYes: async () => {
      try {
        await deleteEbook(book.id);
        toast(hasTrash ? inTrash(t('The book is in the trash')) : t('Book deleted'), hasTrash
          ? { label: t('Undo'), onClick: () => restoreEbook(book.id).then(() => navigate(`/book/${book.id}`), (err) => toast(message(err.message))) }
          : undefined);
        navigate(lastLibrary());
      } catch (err) {
        toast(err.message);
      }
    },
  });

  return (
    <section className="book-page" ref={pull}>
      <Link to={lastLibrary()} data-back className="btn btn-flat btn-small book-back"><Icon name="back" size={16} /> {t('Back')}</Link>
      <div className="book-top">
        <CoverTint book={book} />
        <Link to={`/read/${book.id}`} className="book-cover opens-book" aria-label={openLabel(book)} title={openName(book)}><EbookCover book={book} /><span><Icon name="play" size={20} filled /></span></Link>
        <div className="book-main">
          <h1>{book.title}</h1>
          {book.author && <p className="book-by">{book.author}</p>}
          {book.series && <Link to={`/library?series=${encodeURIComponent(book.series)}`} className="book-series">{seriesLabel(book)}</Link>}
          {(book.position || finished) && (
            <div className="book-read">
              {place.chapter && !finished && <span>{place.chapter}</span>}
              {!finished && <span className="progress" role="img" aria-label={t('{percent} read', { percent })}><span style={{ width: percent }} /></span>}
              <span className="muted">
                {finished ? t('Read to the end') : isAudio(book) ? leftText(book) : t('{percent} read', { percent })}
                {!finished && !isAudio(book) && place.minutes > 0 && ` · ${t('{time} to the end', { time: formatTime(place.minutes * 60) })}`}
              </span>
            </div>
          )}
          <div className="book-actions">
            <button type="button" className="btn btn-icon" aria-pressed={book.favorite} aria-label={t('Favorite')} title={t('Favorite')} onClick={() => mark({ favorite: !book.favorite })}><Icon name="star" filled={book.favorite} /></button>
            <button type="button" className="btn btn-icon" aria-pressed={finished} aria-label={t('Read to the end')} title={finished ? t('Not finished yet') : t('Mark as finished')} onClick={() => mark({ finished: !finished })}><Icon name="check" /></button>
            <button type="button" className="btn btn-icon" aria-label={t('Edit')} title={t('Edit')} onClick={() => setEditing(true)}><Icon name="edit" /></button>
            <button type="button" className="btn btn-icon" aria-label={t('Delete')} title={t('Delete')} onClick={askToDelete}><Icon name="trash" /></button>
          </div>
        </div>
      </div>

      <dl className="book-facts">
        <Fact name={isAudio(book) ? t('Listening time') : t('Reading time')}>{seconds > 0 && formatTime(seconds)}</Fact>
        <Fact name={t('Year')}>{book.year}</Fact>
        <Fact name={t('Language')}>{language && languageName(language, locale())}</Fact>
        <Fact name={t('Publisher')}>{book.publisher}</Fact>
        <Fact name={t('Categories')}>{categories.join(', ')}</Fact>
        <Fact name={t('Shelves')}>{book.shelves?.length > 0 && book.shelves.map((name, i) => <span key={name}>{i > 0 && ', '}<Link to={`/library?shelf=${encodeURIComponent(name)}`}>{name}</Link></span>)}</Fact>
        <Fact name={t('File')}>{`${FORMATS[book.format]}, ${formatSize(book.sizeBytes)}`}</Fact>
        <Fact name={t('Added')}>{formatDate(book.createdAt)}</Fact>
      </dl>

      {about && <About text={about} />}

      <section>
        <h2>{t('Notes')}{notes.length > 0 && <span className="count">{notes.length}</span>}</h2>
        <ThoughtForm ebookId={book.id} onSaved={(note) => setNotes((prev) => [note, ...prev])} />
        <NoteGrid>
          {(all ? notes : notes.slice(0, FEW)).map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              onLinked={load}
              onGo={(n) => navigate(`/read/${book.id}?at=${encodeURIComponent(n.position)}`)}
              onSaved={(saved) => setNotes((prev) => prev.map((n) => (n.id === saved.id ? saved : n)))}
              onDeleted={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
            />
          ))}
        </NoteGrid>
        {!all && notes.length > FEW && <button type="button" className="btn show-all" onClick={() => setAll(true)}>{t('Show all notes')} <span className="muted">{notes.length}</span></button>}
      </section>

      {editing && (
        <EditBookDialog
          book={book}
          books={books}
          onSaved={() => { setEditing(false); load(); }}
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}
