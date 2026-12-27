// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext.js';
import { coverUrl, deleteEbook, getEbooks, pickBooks, readPicked, updateEbook, uploadCover, uploadEbook } from '#api/libraryApi.js';
import BookCover from '../components/BookCover.jsx';
import EditBookDialog from '../components/EditBookDialog.jsx';
import EmptyState from '../components/EmptyState.jsx';
import FolderDialog from '../components/FolderDialog.jsx';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import TextResults from '../components/TextResults.jsx';
import PageHeader, { SearchField } from '../components/PageHeader.jsx';
import { t } from '../i18n/index.js';
import { inspectBook, shrinkCover } from '../reader/engine.js';
import { indexBooks } from '../reader/indexer.js';
import { useBooksFolder } from '../reader/useBooksFolder.js';
import { addFromCalibre, canChooseFolder, chooseCalibre, getCalibreCover, onSync } from '#api/folderApi.js';
import { isApp, MAX_MB } from '#api/platform.js';
import { canSearchText } from '#api/searchApi.js';
import { ACCEPT, FORMATS, formatSize, isBookFile } from '../utils/bookFiles.js';
import { bySeries, isInGroup, seriesLabel, seriesOf, shelvesOf } from '../utils/shelves.js';
import { compareTitles } from '../utils/titles.js';

const SORTS = {
  recent: () => 0, // the server already sorts: last opened first
  title: (a, b) => compareTitles(a.title, b.title),
  progress: (a, b) => b.progress - a.progress,
};

// shelves in the sidebar: /library/reading and so on
const SHELVES = {
  all: { title: 'All books', keep: () => true },
  reading: { title: 'Reading now', keep: (b) => b.position && b.progress < 0.99, empty: 'Open a book and it will appear here.' },
  favorites: { title: 'Favorites', keep: (b) => b.favorite, empty: 'Press the star on a book to keep it here.' },
  finished: { title: 'Finished', keep: (b) => b.progress >= 0.99, empty: 'Books you have read to the end will be here.' },
};

const Cover = ({ book }) => (
  <BookCover title={book.title} author={book.author} label={book.title} fallbackLabel={FORMATS[book.format]} photo={book.hasCover ? coverUrl(book.id) : null} />
);

export default function LibraryPage() {
  const { toast, confirm } = useApp();
  const shelfId = useParams().shelf ?? 'all';
  const shelf = SHELVES[shelfId] ?? SHELVES.all;
  const [ebooks, setEbooks] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? ''); // after a found place the search is here again
  const [sort, setSort] = useState('recent');
  const [format, setFormat] = useState('all');
  const [uploading, setUploading] = useState(null); // { name, number, total }
  const [failed, setFailed] = useState([]); // [{ name, reason }]
  const [editing, setEditing] = useState(null); // the book in the dialog
  const [dragging, setDragging] = useState(false);
  const [waiting, setWaiting] = useState(0); // books without an index for the search
  const [inText, setInText] = useState(false); // the search found something inside the books
  const [choosing, setChoosing] = useState(canChooseFolder && Boolean(useLocation().state?.folder)); // the dialog about the folder, the settings can open it
  const inputRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setEbooks(await getEbooks());
      setStatus('ready');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }, []);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);

  const { folder, loadFolder } = useBooksFolder({
    onAdd: load,
    onFile: setUploading,
    onFail: (file) => setFailed((prev) => [...prev, file]),
  });

  // the text of new books is read in the background
  const books = useRef([]);
  books.current = ebooks;
  useEffect(() => {
    if (ebooks.length) indexBooks(() => books.current, setWaiting, load);
  }, [ebooks, load]);

  async function uploadOne(file) {
    if (!isBookFile(file.name)) throw new Error(t('this format is not supported'));
    if (file.size > MAX_MB * 1024 * 1024) throw new Error(t('more than {size} MB', { size: MAX_MB }));
    const book = pickBooks ? await readPicked(file) : file;
    const info = await inspectBook(book).catch(() => {
      throw new Error(t('the file is broken or protected'));
    });
    const ebook = await uploadEbook(file, info);
    if (info.cover) await uploadCover(ebook.id, info.cover).catch(() => {}); // the book is already saved
    return true;
  }

  // false = this book was here before
  async function takeFromCalibre({ number, size }) {
    if (size > MAX_MB * 1024 * 1024) throw new Error(t('more than {size} MB', { size: MAX_MB }));
    const { book, added } = await addFromCalibre(number);
    if (!book.hasCover) await getCalibreCover(number).then(shrinkCover).then((cover) => uploadCover(book.id, cover)).catch(() => {});
    return added;
  }

  async function upload(files, addOne = uploadOne) {
    if (uploading || !files.length) return;
    const errors = [];
    let added = 0;
    let shown = 0;
    for (const [i, file] of files.entries()) {
      setUploading({ name: file.name, number: i + 1, total: files.length });
      try {
        if (await addOne(file)) added += 1;
        // each book appears on the shelf at once, but thousands of them only once a second
        if (Date.now() - shown > 1000) {
          await load();
          shown = Date.now();
        }
      } catch (err) {
        errors.push({ name: file.name, reason: err.message });
      }
    }
    await load();
    setUploading(null);
    setFailed(errors);
    if (added || !errors.length) toast(added ? t('{count} books added', { count: added }) : t('All these books are here already'));
  }

  async function choose() {
    if (!pickBooks) return inputRef.current.click();
    try {
      await upload(await pickBooks());
    } catch (err) {
      toast(err.message);
    }
  }

  async function remove(ebook) {
    try {
      await deleteEbook(ebook.id);
      setEbooks((prev) => prev.filter((b) => b.id !== ebook.id));
      toast(t('Book deleted'));
    } catch (err) {
      toast(err.message);
    }
  }

  async function toggleFavorite(book) {
    try {
      const saved = await updateEbook(book.id, { favorite: !book.favorite });
      setEbooks((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
    } catch (err) {
      toast(err.message);
    }
  }

  const text = search.trim().toLowerCase();
  const group = { shelf: params.get('shelf'), series: params.get('series') };
  const inGroup = group.shelf || group.series;
  // in the address, so it is the same after the book is closed
  const chooseGroup = (value) => setParams(value ? { [value.slice(0, value.indexOf(':'))]: value.slice(value.indexOf(':') + 1) } : {}, { replace: true });
  const shelves = shelvesOf(ebooks);
  const series = seriesOf(ebooks);
  const onShelf = ebooks.filter((b) => shelf.keep(b) && isInGroup(b, group));
  const formats = [...new Set(onShelf.map((b) => FORMATS[b.format]))].sort();
  const shown = onShelf
    .filter((b) => format === 'all' || FORMATS[b.format] === format)
    .filter((b) => [b.title, b.author, b.series, ...(b.shelves ?? [])].join(' ').toLowerCase().includes(text))
    .sort(group.series ? bySeries : SORTS[sort]);
  // the big card on top: the last opened book that is started and not finished
  const current = shelfId === 'all' && !inGroup && !text && format === 'all' && ebooks.find((b) => b.position && b.progress < 0.99);
  const percent = (book) => `${Math.round(book.progress * 100)}%`;

  return (
    <section
      className="library"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        upload([...e.dataTransfer.files]);
      }}
    >
      <PageHeader title={t(shelf.title)} count={status === 'ready' ? shown.length : undefined}>
        <SearchField value={search} onChange={setSearch} placeholder={t('Search my books')} />
        {canChooseFolder && (
          <button type="button" className="btn btn-flat btn-icon" aria-label={t('Books folder')} title={t('Books folder')} onClick={() => setChoosing(true)}>
            <Icon name="folder" size={18} />
          </button>
        )}
        <button type="button" className="btn btn-primary" disabled={Boolean(uploading)} onClick={choose}>
          <Icon name="upload" size={16} /> {uploading ? t('Uploading…') : t('Add books')}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            upload([...e.target.files]);
            e.target.value = ''; // so the same file can be picked again
          }}
        />
      </PageHeader>

      {dragging && <div className="drop-hint"><Icon name="upload" size={40} /> {t('Drop the books here')}</div>}
      {uploading && (
        <p className="uploading" role="status">
          <span className="spinner" /> {uploading.total > 1 && `${uploading.number} / ${uploading.total}: `}{uploading.name}
        </p>
      )}
      {failed.length > 0 && (
        <div className="failed" role="alert">
          <strong>{t('Not added')}</strong>
          <ul>{failed.map((f) => <li key={f.name}>{f.name}: {f.reason}</li>)}</ul>
          <button type="button" className="btn btn-flat btn-small btn-icon" onClick={() => setFailed([])} aria-label={t('Hide')}><Icon name="close" size={16} /></button>
        </div>
      )}

      {status !== 'ready' && <FetchState status={status} error={error} onRetry={load} what="your library" />}
      {status === 'ready' && ebooks.length === 0 && !uploading && (
        <EmptyState icon="library" title={t('Your library is empty')} text={`${t('Drop books here: EPUB, PDF, DjVu, FB2, MOBI, AZW3, CBZ, TXT, Markdown or HTML, up to {size} MB each.', { size: MAX_MB })}${isApp ? '' : ` ${t('Only you can see your files.')}`}`}>
          <button type="button" className="btn btn-primary btn-big" onClick={choose}>{t('Choose files')}</button>
        </EmptyState>
      )}

      {current && (
        <Link to={`/read/${current.id}`} className="continue">
          <Cover book={current} />
          <span className="continue-info">
            <span className="continue-label">{t('Continue reading')}</span>
            <strong>{current.title}</strong>
            <span className="muted">{current.author}</span>
            <span className="progress"><span style={{ width: percent(current) }} /></span>
            <span className="muted">{t('{percent} read', { percent: percent(current) })}</span>
          </span>
          <span className="btn btn-primary">{t('Open')}</span>
        </Link>
      )}

      {(onShelf.length > 1 || inGroup) && (
        <div className="filters">
          <div className="segmented" role="group" aria-label={t('Format')}>
            {['all', ...formats].map((name) => (
              <button key={name} type="button" aria-pressed={format === name} onClick={() => setFormat(name)}>{name === 'all' ? t('All') : name}</button>
            ))}
          </div>
          {shelves.length + series.length > 0 && (
            <select value={group.shelf ? `shelf:${group.shelf}` : group.series ? `series:${group.series}` : ''} onChange={(e) => chooseGroup(e.target.value)} aria-label={t('Shelf or series')}>
              <option value="">{t('All shelves')}</option>
              {shelves.length > 0 && <optgroup label={t('Shelves')}>{shelves.map((name) => <option key={name} value={`shelf:${name}`}>{name}</option>)}</optgroup>}
              {series.length > 0 && <optgroup label={t('Series')}>{series.map((name) => <option key={name} value={`series:${name}`}>{name}</option>)}</optgroup>}
            </select>
          )}
          {!group.series && <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('Sort')}>
            <option value="recent">{t('Last opened')}</option>
            <option value="title">{t('By title')}</option>
            <option value="progress">{t('Most read')}</option>
          </select>}
        </div>
      )}
      {ebooks.length > 0 && shown.length === 0 && !(text && inText) && (
        <EmptyState icon="library" title={onShelf.length ? t('Nothing found') : t('This shelf is empty')} text={onShelf.length ? t('Try another word or format.') : t(shelf.empty ?? '')} />
      )}

      <ul className="shelf-grid">
        {shown.map((book) => (
          <li key={book.id} className="book">
            <Link to={`/read/${book.id}`} className="book-link">
              <span className="cover-place"><Cover book={book} /></span>
              <span className="book-info">
                <span className="book-title">{book.title}</span>
                <span className="book-author">{book.author}</span>
                {book.series && <span className="book-author">{seriesLabel(book)}</span>}
                <span className="progress"><span style={{ width: percent(book) }} /></span>
                <span className="muted">{FORMATS[book.format]} · {formatSize(book.sizeBytes)} · {percent(book)}</span>
              </span>
            </Link>
            <button
              type="button"
              className={`fav fav-star${book.favorite ? ' on' : ''}`}
              aria-pressed={book.favorite}
              aria-label={t('Favorite: {title}', book)}
              title={t('Favorite')}
              onClick={() => toggleFavorite(book)}
            >
              <Icon name="star" size={16} filled={book.favorite} />
            </button>
            <div className="book-tools">
              <button type="button" className="fav" aria-label={t('Edit {title}', book)} title={t('Edit title')} onClick={() => setEditing(book)}>
                <Icon name="edit" size={16} />
              </button>
              <button
                type="button"
                className="fav"
                aria-label={t('Delete {title}', book)}
                title={t('Delete')}
                onClick={() =>
                  confirm({
                    title: t('Delete this book?'),
                    text: `${t('“{title}” and all its bookmarks, comments and thoughts will be deleted.', book)}${folder ? ` ${t('The file moves to “.deleted” in your books folder.')}` : ''}`,
                    action: t('Delete'),
                    onYes: () => remove(book),
                  })
                }
              >
                <Icon name="trash" size={16} />
              </button>
            </div>
          </li>
        ))}
      </ul>

      {canSearchText && text && <TextResults query={text} books={ebooks} waiting={waiting} onFound={setInText} />}

      {choosing && (
        <FolderDialog folder={folder} onChanged={async () => { await loadFolder(); await load(); }} onClose={() => setChoosing(false)}
          onCalibre={async () => {
            const found = await chooseCalibre();
            if (!found) return;
            setChoosing(false);
            upload(found, takeFromCalibre);
          }}
        />
      )}

      {editing && (
        <EditBookDialog
          book={editing}
          books={ebooks}
          onSaved={(saved) => {
            setEbooks((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
