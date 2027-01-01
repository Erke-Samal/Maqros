// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { howLong, inTrash, loadTrash } from '../utils/trash.js';
import { onRestored } from '../utils/noteTrash.js';
import { useApp } from '../context/AppContext.js';
import { chooseAudio, hasAudio } from '#api/audioApi.js';
import { canFind } from '#api/finderApi.js';
import { hasCatalogs } from '#api/catalogApi.js';
import { arrangeBook, deleteEbook, getEbooks, hasShelves, hasTrash, pickBooks, readPicked, restoreEbook, updateEbook, uploadCover, uploadEbook } from '#api/libraryApi.js';
import AddToShelfDialog from '../components/AddToShelfDialog.jsx';
import ArrangeManyDialog from '../components/ArrangeManyDialog.jsx';
import { EbookCover } from '../components/BookCover.jsx';
import BookMenu from '../components/BookMenu.jsx';
import EditBookDialog from '../components/EditBookDialog.jsx';
import EmptyState from '../components/EmptyState.jsx';
import FindManyDialog from '../components/FindManyDialog.jsx';
import FolderDialog from '../components/FolderDialog.jsx';
import FetchState from '../components/FetchState.jsx';
import Glide, { orderOf } from '../components/Glide.jsx';
import Icon from '../components/Icon.jsx';
import TextResults from '../components/TextResults.jsx';
import Popover from '../components/Popover.jsx';
import PageHeader, { SearchField } from '../components/PageHeader.jsx';
import SaveSearchDialog from '../components/SaveSearchDialog.jsx';
import Welcome from '../components/Welcome.jsx';
import { ShelfLook } from '../components/LookChoices.jsx';
import BookPanel from './library/BookPanel.jsx';
import NowReading from './library/NowReading.jsx';
import Showcase from './library/Showcase.jsx';
import { Bar, MoreButton } from './library/parts.jsx';
import useHold from '../utils/useHold.js';
import { useKept } from '../utils/kept.js';
import './library/library.css';
import { locale, message, t } from '../i18n/index.js';
import { Choice } from '../reader/ReaderSettings.jsx';
import { inspectBook, shrinkCover, whyNot } from '../reader/engine.js';
import { indexBooks } from '../reader/indexer.js';
import { useBooksFolder } from '../reader/useBooksFolder.js';
import { addFound, addFromCalibre, canChooseFolder, chooseCalibre, chooseFolder, getCalibreCover, hasCopy, onSync, readFound } from '#api/folderApi.js';
import { MAX_MB } from '#api/platform.js';
import { canSearchText } from '#api/searchApi.js';
import { forgetSearch, loadSearches, readSearch, saveSearch } from '../utils/bookSearch.js';
import { openLabel, readText } from '../utils/audioBook.js';
import { ACCEPT, FORMATS, isAudioFile, isBookFile } from '../utils/bookFiles.js';
import { CATEGORIES, categoriesOf, languageCode, languageName } from '../utils/categories.js';
import { isAndroid } from '../utils/device.js';
import { softly } from '../utils/coverTitle.js';
import { droppedFiles } from '../utils/dropped.js';
import { growCover, isPlainClick } from '../utils/moves.js';
import { isReading } from '../utils/reading.js';
import { bySeries, categoriesIn, doublesOf, groupBooks, isInGroup, languagesOf, seriesLabel, seriesOf, shelvesOf } from '../utils/shelves.js';
import { compareTitles } from '../utils/titles.js';
import { useMedia, usePhone } from '../utils/useWide.js';
import { isHidden, shelfLookOf } from '../theme.js';

const SORTS = {
  recent: { label: 'Last opened', order: () => 0 }, // the server already sorts: last opened first
  added: { label: 'Newest here', order: (a, b) => b.createdAt.localeCompare(a.createdAt) },
  title: { label: 'By title', order: (a, b) => compareTitles(a.title, b.title) },
  author: { label: 'By author', order: (a, b) => !a.author - !b.author || compareTitles(a.author ?? '', b.author ?? '') || compareTitles(a.title, b.title) },
  progress: { label: 'Most read', order: (a, b) => b.progress - a.progress },
  size: { label: 'Biggest first', order: (a, b) => b.sizeBytes - a.sizeBytes },
};

// the shelf with headings. '' = nothing is known, such books are at the end
const GROUPS = {
  none: { label: 'Without groups' },
  author: { label: 'Group by author', nameOf: (b) => b.author ?? '' },
  category: { label: 'Group by category', nameOf: (b) => t(CATEGORIES[categoriesOf(b)[0]] ?? '') },
  series: { label: 'Group by series', nameOf: (b) => b.series ?? '', order: bySeries, onlyApp: true },
  language: { label: 'Group by language', nameOf: (b) => nameOfLanguage(languageCode(b.language)), onlyApp: true },
  format: { label: 'Group by format', nameOf: (b) => FORMATS[b.format] },
};
const nameOfLanguage = (code) => (code ? languageName(code, locale()) : '');

// the choice of the reader stays for the next time
function useSaved(key, choices) {
  const [value, setValue] = useState(() => {
    const saved = localStorage.getItem(key);
    return Object.hasOwn(choices, saved ?? '') ? saved : Object.keys(choices)[0];
  });
  return [value, (next) => {
    localStorage.setItem(key, next);
    setValue(next);
  }];
}

// shelves in the sidebar: /library/reading and so on
const SHELVES = {
  all: { title: 'All books', keep: () => true },
  reading: { title: 'Reading now', keep: isReading, empty: 'Open a book and it will appear here.' },
  favorites: { title: 'Favorites', keep: (b) => b.favorite, empty: 'Press the star on a book to keep it here.' },
  finished: { title: 'Finished', keep: (b) => b.finished, empty: 'Mark a book as finished and it will be here.' },
};

// how the books stand on the shelf
const VIEWS = { covers: true, list: true };
const COVERS = { medium: true, small: true, large: true };

let isSeen = false; // the shelf comes up one book after another only once, when the program starts

export default function LibraryPage({ look, onLook }) {
  const { toast, confirm, onBooks, addRecordings, showTrash } = useApp();
  const navigate = useNavigate();
  const { shelf: shelfParam } = useParams();
  const shelfId = shelfParam ?? 'all';
  const shelf = SHELVES[shelfId] ?? SHELVES.all;
  const [ebooks, setEbooks] = useKept('ebooks', []);
  const [status, setStatus] = useKept('ebooks-status', 'loading');
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? ''); // after a found place the search is here again
  // the address keeps the words, so the way back from a book leads to the same list
  const written = params.get('q') ?? '';
  useEffect(() => {
    if (written === search) return;
    const timer = setTimeout(() => setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (search) next.set('q', search);
      else next.delete('q');
      return next;
    }, { replace: true }), 150); // before the found places are there
    return () => clearTimeout(timer);
  }, [search, written, setParams]);
  const [sort, setSort] = useSaved('library-sort', SORTS);
  const [grouping, setGrouping] = useSaved('library-groups', GROUPS);
  const [view, setView] = useSaved('library-view', VIEWS);
  const [covers, setCovers] = useSaved('library-covers', COVERS);
  const [picked, setPicked] = useState(null); // ids of the books that are selected, null = books open as usual
  const [shelving, setShelving] = useState(null); // the dialog that puts books on a shelf: 'picked' or one book
  const [arranging, setArranging] = useState(false); // the dialog that changes all of them
  const [searches, setSearches] = useState(loadSearches);
  const [naming, setNaming] = useState(false); // the dialog that gives the search a name
  const stopped = useRef(false); // the reader does not want to wait for the other books
  const [format, setFormat] = useState('all');
  const [uploading, setUploading] = useState(null); // { name, number, total }
  const [failed, setFailed] = useState([]); // [{ name, reason }]
  const [editing, setEditing] = useState(null); // the book in the dialog
  const [menuOf, setMenuOf] = useState(null); // the book whose menu is open
  const [dragging, setDragging] = useState(false);
  const [soundHint, setSoundHint] = useState(false); // a page does not know where a dropped file lies, so a recording is chosen again
  const [waiting, setWaiting] = useState(0); // books without an index for the search
  const [inText, setInText] = useState(false); // the search found something inside the books
  const [choosing, setChoosing] = useState(canChooseFolder && Boolean(useLocation().state?.folder)); // the dialog about the folder, the settings can open it
  const [trashed, setTrashed] = useKept('trashed', 0); // how many deleted things can come back
  const inputRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const [books, trash] = await Promise.all([getEbooks(), loadTrash()]);
      setEbooks(books);
      setTrashed(trash.length);
      setStatus('ready');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }, [setEbooks, setStatus, setTrashed]);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);
  useEffect(() => onRestored(load), [load]);

  // the sidebar shows the shelves
  useEffect(() => {
    if (status === 'ready') onBooks(ebooks);
  }, [ebooks, status, onBooks]);

  const { folder, loadFolder } = useBooksFolder({
    onAdd: load,
    onFile: setUploading,
    onFail: (file) => setFailed((prev) => [...prev, file]),
  });

  // the text of new books is read in the background
  const books = useRef([]);
  books.current = ebooks;
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    // of a thousand new books each one tells something, the list is loaded once for many of them
    const onChange = () => {
      timer.current ??= setTimeout(() => {
        timer.current = null;
        load();
      }, 1500);
    };
    if (ebooks.length) indexBooks(() => books.current, setWaiting, onChange);
  }, [ebooks, load]);

  async function uploadOne(file) {
    if (!isBookFile(file.name)) throw new Error(t('this format is not supported'));
    if (file.size > MAX_MB * 1024 * 1024) throw new Error(t('more than {size} MB', { size: MAX_MB }));
    const book = pickBooks ? await readPicked(file) : file;
    const info = await inspectBook(book).catch((err) => {
      throw whyNot(err);
    });
    const ebook = await uploadEbook(file, info);
    if (info.cover) await uploadCover(ebook.id, info.cover).catch(() => {}); // the book is already saved
    return true;
  }

  // the file is copied by the core, the page only reads its title and cover. false = this book was here before
  async function takeFromFolder(file) {
    if (file.size > MAX_MB * 1024 * 1024) throw new Error(t('more than {size} MB', { size: MAX_MB }));
    if (await hasCopy(file.number)) return false;
    const info = await inspectBook(await readFound(file)).catch((err) => {
      throw whyNot(err);
    });
    const book = await addFound(file.number, info);
    if (info.cover) await uploadCover(book.id, info.cover).catch(() => {});
    return true;
  }

  async function importCalibre() {
    const found = await chooseCalibre();
    if (!found) return;
    setChoosing(false);
    upload(found, takeFromCalibre);
  }

  async function chooseMany() {
    const found = await chooseFolder();
    if (!found) return;
    const files = found.calibre ?? found.files;
    if (!files.length) throw new Error(t('There are no books in this folder'));
    setChoosing(false);
    upload(files, found.calibre ? takeFromCalibre : takeFromFolder);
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
    let known = 0;
    stopped.current = false;
    let shown = 0;
    for (const [i, file] of files.entries()) {
      if (stopped.current) break;
      setUploading({ name: file.name, number: i + 1, total: files.length });
      try {
        if (await addOne(file)) added += 1;
        else known += 1;
        // each book appears on the shelf at once, but thousands of them only once a second
        if (Date.now() - shown > 1000) {
          await load();
          shown = Date.now();
        }
      } catch (err) {
        if (err.status === 409 && files.length > 1) known += 1;
        else errors.push({ name: file.name, reason: err.message });
      }
    }
    await load();
    setUploading(null);
    setFailed(errors);
    const news = [added && t('{count} books added', { count: added }), known && added && t('{count} were here already', { count: known })].filter(Boolean);
    if (news.length) toast(news.join('. '));
    else if (known) toast(t('All these books are here already'));
  }

  async function choose() {
    if (!pickBooks) return inputRef.current.click();
    try {
      await upload(await pickBooks());
    } catch (err) {
      toast(err.message);
    }
  }

  function addSound(folder) {
    setSoundHint(false);
    addRecordings(() => chooseAudio(folder));
  }

  function takeFiles(files) {
    const books = hasAudio ? files.filter(({ name }) => !isAudioFile(name)) : files;
    setSoundHint(books.length < files.length);
    return upload(books);
  }

  async function remove(ebook) {
    try {
      await deleteEbook(ebook.id);
      await load();
      toast(hasTrash ? inTrash(t('The book is in the trash')) : t('Book deleted'), undoOf([ebook.id]));
    } catch (err) {
      toast(err.message);
    }
  }

  // the button in the message about deleted books
  const undoOf = (ids) => (hasTrash && ids.length ? { label: t('Undo'), onClick: () => putBack(ids) } : undefined);
  async function putBack(ids) {
    try {
      for (const id of ids) await restoreEbook(id);
    } catch (err) {
      toast(message(err.message));
    }
    await load();
  }

  async function removePicked() {
    const ids = [];
    await forPicked(async (book) => {
      await deleteEbook(book.id);
      ids.push(book.id);
    });
    if (ids.length) toast(hasTrash ? inTrash(t('Books in the trash: {number}', { number: ids.length })) : t('Books deleted: {number}', { number: ids.length }), undoOf(ids));
  }

  const toggleFavorite = (book) => mark(book, { favorite: !book.favorite });
  const toggleFinished = (book) => mark(book, { finished: !book.finished });
  async function mark(book, change) {
    try {
      const saved = await updateEbook(book.id, change);
      setEbooks((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
    } catch (err) {
      toast(err.message);
    }
  }

  const askToDelete = (book) => confirm({
    title: t('Delete this book?'),
    text: `${hasTrash ? `${t('“{title}” goes to the trash with its bookmarks, comments and thoughts.', book)} ${howLong()}` : t('“{title}” and all its bookmarks, comments and thoughts will be deleted.', book)}${folder ? ` ${t('The file moves to “.deleted” in your books folder.')}` : ''}`,
    action: t('Delete'),
    onYes: () => remove(book),
  });

  const toggle = (id) => setPicked((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  // one action for all selected books, one by one
  async function forPicked(action) {
    let done = 0;
    try {
      // in the order on the screen, then the ones that a filter hides
      const order = [...new Set([...sections.flatMap(([, list]) => list), ...ebooks])];
      for (const book of order.filter((b) => picked.has(b.id))) {
        await action(book, done);
        done += 1;
      }
      setPicked(null);
    } catch (err) {
      toast(err.message);
    }
    await load();
    return done;
  }

  const [finding, setFinding] = useState(null); // books for which covers and descriptions are looked for

  const text = search.trim();
  const names = { nameOfCategory: (key) => t(CATEGORIES[key]), nameOfLanguage };
  const wanted = readSearch(text, names);
  const group = { shelf: params.get('shelf'), series: params.get('series'), category: params.get('category'), language: params.get('language'), doubles: params.get('doubles'), search: params.get('search') };
  const chosen = Object.entries(group).find(([, value]) => value);
  const inGroup = Boolean(chosen);
  // in the address, so it is the same after the book is closed
  const chooseGroup = (value) => setParams(value ? { [value.slice(0, value.indexOf(':'))]: value.slice(value.indexOf(':') + 1) } : {}, { replace: true });
  const saved = group.search && searches.find((one) => one.name === group.search);
  const isSaved = saved ? readSearch(saved.query, names).check : () => !group.search;
  const shelves = shelvesOf(ebooks);
  const series = seriesOf(ebooks);
  const categories = useMemo(() => categoriesIn(ebooks), [ebooks]);
  const languages = useMemo(() => languagesOf(ebooks), [ebooks]);
  const doubles = useMemo(() => doublesOf(ebooks), [ebooks]);
  const onShelf = ebooks.filter((b) => shelf.keep(b) && isInGroup(b, group) && (!group.doubles || doubles.has(b.id)) && isSaved(b));
  const formats = [...new Set(onShelf.map((b) => FORMATS[b.format]))].sort();
  const ofFormat = onShelf.filter((b) => format === 'all' || FORMATS[b.format] === format);
  const exact = ofFormat.filter(wanted.check);
  const shown = (exact.length || !text ? exact : ofFormat.filter(wanted.loose))
    .sort(group.series ? bySeries : group.doubles ? SORTS.title.order : SORTS[sort].order);
  const { nameOf, order } = (!group.series && GROUPS[grouping]) || GROUPS.none;
  const sections = nameOf ? groupBooks(shown, nameOf).map(([name, list]) => [name, order && name ? list.sort(order) : list]) : [[null, shown]];
  const phone = usePhone();
  const shape = shelfLookOf(look, phone);
  const isTable = shape === 'catalog';
  const withNames = isTable || view === 'list' || !isHidden(look, 'titles');
  const withRead = !isHidden(look, 'read');
  // the first page: the books that are being read, last opened first. every search or filter goes back to the plain shelf
  const isFront = !shelfParam && !inGroup && !picked && !text && format === 'all' && status === 'ready';
  const now = isFront ? ebooks.filter(isReading) : [];
  const calmTop = shape === 'calm' && now.length > 0 && !isHidden(look, 'now');
  const isShowcase = shape === 'showcase' && isFront && ebooks.length > 0;
  const hasPanel = useMedia('(min-width: 1080px)') && isTable && !picked && !isHidden(look, 'info');
  const [chosenId, setChosenId] = useState(null); // the book beside the table
  const told = hasPanel && (shown.find(({ id }) => id === chosenId) ?? shown[0]);
  const withSeries = shown.some((b) => b.series);
  const filtersOn = (format !== 'all') + inGroup;
  const groupName = { shelf: group.shelf, series: group.series, category: group.category && t(CATEGORIES[group.category] ?? ''), language: nameOfLanguage(group.language), doubles: group.doubles && t('The same book twice'), search: group.search }[chosen?.[0]];

  const [first, setFirst] = useState(!isSeen);
  useEffect(() => {
    if (!first || status !== 'ready') return;
    isSeen = true;
    const timer = setTimeout(() => setFirst(false), 800);
    return () => clearTimeout(timer);
  }, [first, status]);

  function open(e, to) {
    if (!isPlainClick(e) || to.startsWith('/read/')) return;
    e.preventDefault();
    growCover(e.currentTarget.closest('.book, .now-book')?.querySelector('.cover'), () => navigate(to));
  }
  // while books are being selected, a press marks one instead of opening it
  const pressing = (book, to) => (picked ? {
    role: 'checkbox',
    'aria-label': book.title,
    'aria-checked': picked.has(book.id),
    onClick: (e) => {
      e.preventDefault();
      toggle(book.id);
    },
  } : hasPanel ? {
    'aria-current': told?.id === book.id || undefined,
    onClick: (e) => {
      if (!isPlainClick(e)) return;
      e.preventDefault();
      setChosenId(book.id);
    },
  } : { onClick: (e) => open(e, to) });

  const holding = useHold((id) => {
    const book = !picked && ebooks.find((one) => String(one.id) === id);
    if (book) setMenuOf(book);
    return Boolean(book);
  });

  const many = onShelf.length > 1 || inGroup;
  // what is needed now and then is behind the three dots
  const rare = [
    many && !picked && { icon: 'select', name: t('Select'), run: () => setPicked(new Set()) },
    canChooseFolder && { icon: 'folder', name: t('Books folder'), run: () => setChoosing(true) },
    trashed > 0 && { icon: 'trash', name: t('Trash'), run: showTrash },
  ].filter(Boolean);
  const tools = ( // always in the header: in another place React would build the windows anew and close the open one
    <div className="page-icons">
      {many && (
        <Popover quiet mark={filtersOn > 0} icon="filter" label={filtersOn ? `${t('Filter')} · ${filtersOn}` : t('Filter')}>
          <div className="field">
            {t('Format')}
            <div className="segmented" role="group" aria-label={t('Format')}>
              {['all', ...formats].map((name) => (
                <button key={name} type="button" aria-pressed={format === name} onClick={() => setFormat(name)}>{name === 'all' ? t('All') : name}</button>
              ))}
            </div>
          </div>
          {(shelves.length + series.length + categories.length + doubles.size + searches.length > 0 || languages.length > 1 || inGroup) && (
            <select value={chosen ? chosen.join(':') : ''} onChange={(e) => chooseGroup(e.target.value)} aria-label={t('Shelf or category')}>
              <option value="">{t('All shelves')}</option>
              {shelves.length > 0 && <optgroup label={t('Shelves')}>{shelves.map((name) => <option key={name} value={`shelf:${name}`}>{name}</option>)}</optgroup>}
              {series.length > 0 && <optgroup label={t('Series')}>{series.map((name) => <option key={name} value={`series:${name}`}>{name}</option>)}</optgroup>}
              {categories.length > 0 && <optgroup label={t('Categories')}>{categories.map((key) => <option key={key} value={`category:${key}`}>{t(CATEGORIES[key])}</option>)}</optgroup>}
              {languages.length > 1 && <optgroup label={t('Languages')}>{languages.map((code) => <option key={code} value={`language:${code}`}>{nameOfLanguage(code)}</option>)}</optgroup>}
              {searches.length > 0 && <optgroup label={t('Saved searches')}>{searches.map(({ name }) => <option key={name} value={`search:${name}`}>{name}</option>)}</optgroup>}
              {(doubles.size > 0 || group.doubles) && <option value="doubles:1">{t('The same book twice')}</option>}
            </select>
          )}
          {filtersOn > 0 && <button type="button" className="btn btn-small" onClick={() => { setFormat('all'); chooseGroup(''); }}>{t('Show all books')}</button>}
        </Popover>
      )}
      <Popover quiet icon="grid" label={t('View')}>
        {many && !group.series && <label className="field">
          {t('Sort')}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {Object.entries(SORTS).map(([key, { label }]) => <option key={key} value={key}>{t(label)}</option>)}
          </select>
        </label>}
        {many && !group.series && <label className="field">
          {t('Groups')}
          <select value={grouping} onChange={(e) => setGrouping(e.target.value)}>
            {Object.entries(GROUPS).filter(([, { onlyApp }]) => hasShelves || !onlyApp).map(([key, { label }]) => <option key={key} value={key}>{t(label)}</option>)}
          </select>
        </label>}
        {many && !isTable && <Choice label="Books as" value={view} onChange={setView} options={[['covers', 'Covers'], ['list', 'List']]} />}
        {many && !isTable && view === 'covers' && <Choice label="Size of covers" value={covers} onChange={setCovers} options={[['small', 'Small ones'], ['medium', 'Medium'], ['large', 'Large']]} />}
        <ShelfLook look={look} onLook={onLook} />
      </Popover>
      {picked && <button type="button" className="btn btn-flat btn-icon on" aria-pressed="true" aria-label={t('Selection is on')} title={t('Selection is on')} onClick={() => setPicked(null)}><Icon name="select" size={18} /></button>}
      {rare.length > 0 && (
        <Popover quiet icon="more" label={t('More')}>
          {(close) => (
            <div className="book-menu">
              {rare.map(({ icon, name, run }) => <button key={icon} type="button" aria-label={name} onClick={() => { close(); run(); }}><Icon name={icon} size={18} /> {name}</button>)}
            </div>
          )}
        </Popover>
      )}
    </div>
  );
  const ways = [
    ['books', 'Books', choose],
    ['headphones', 'Audiobook: files', () => addSound(false)],
    !isAndroid && ['folder', 'Audiobook: a folder', () => addSound(true)],
  ].filter(Boolean);
  // the names of the columns, the ones with a sort can be pressed
  const columns = [['title', 'Title', 'title'], withRead && ['read', 'Progress', 'progress'], ['author', 'Author', 'author'], withSeries && ['series', 'Series'], ['format', 'Format']].filter(Boolean);

  return (
    <section
      className={`library library-${shape}${told ? ' library-panel' : ''}`}
      {...holding}
      onDragStart={(e) => e.preventDefault()} // a long press on a cover drags its picture, that is not a new book
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(false);
        droppedFiles(e.dataTransfer).then(takeFiles).catch((err) => toast(err.message));
      }}
    >
      <PageHeader title={(calmTop || isShowcase) && now.length ? t('Reading now') : isShowcase ? t('Library') : t(shelf.title)} count={status === 'ready' && !calmTop && !isShowcase ? shown.length : undefined}>
        {(!isShowcase || phone) && <SearchField value={search} onChange={setSearch} placeholder={t('Search my books')} small={!isTable && !phone} />}
        {tools}
        {hasAudio ? (
          <Popover quiet icon="plus" label={t('Add books')} className="btn btn-flat btn-icon add-books">
            {(close) => (
              <div className="book-menu">
                {ways.map(([icon, name, run]) => <button key={name} type="button" disabled={Boolean(uploading)} onClick={() => { close(); run(); }}><Icon name={icon} size={18} /> {t(name)}</button>)}
              </div>
            )}
          </Popover>
        ) : (
          <button type="button" className="btn btn-flat btn-icon add-books" disabled={Boolean(uploading)} aria-label={uploading ? t('Uploading…') : t('Add books')} title={t('Add books')} onClick={choose}>
            <Icon name="plus" size={20} />
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            takeFiles([...e.target.files]);
            e.target.value = ''; // so the same file can be picked again
          }}
        />
      </PageHeader>

      {dragging && <div className="drop-hint"><Icon name="upload" size={40} /> {t('Drop the books here')}</div>}
      {uploading && (
        <p className="uploading" role="status">
          <span className="spinner" /> <span className="uploading-name">{uploading.total > 1 && `${uploading.number} / ${uploading.total}: `}{uploading.name}</span>
          {uploading.total > 1 && <button type="button" className="btn btn-flat btn-small" onClick={() => { stopped.current = true; }}>{t('Stop')}</button>}
        </p>
      )}
      {soundHint && (
        <div className="audio-hint" role="status">
          <p>{t('Audiobooks are added from here, so that a long recording is not read twice.')}</p>
          <button type="button" className="btn btn-small" onClick={() => addSound(false)}>{t('Choose files')}</button>
          {!isAndroid && <button type="button" className="btn btn-small" onClick={() => addSound(true)}>{t('Choose a folder')}</button>}
          <button type="button" className="btn btn-flat btn-small btn-icon" onClick={() => setSoundHint(false)} aria-label={t('Hide')}><Icon name="close" size={16} /></button>
        </div>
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
        <Welcome onFiles={choose}
          onAudio={hasAudio ? () => addSound(!isAndroid) : null}
          onFolder={canChooseFolder ? () => chooseMany().catch((err) => toast(err.message)) : null}
          onCalibre={canChooseFolder ? () => importCalibre().catch((err) => toast(err.message)) : null}
        />
      )}

      {calmTop && <NowReading books={now} onOpen={open} />}
      {calmTop && <div className="all-head"><h2>{t('All books')}<span className="count">{shown.length}</span></h2></div>}

      {text && ebooks.length > 0 && (
        <p className="search-hint muted">
          <span>{t('Try also')} <code>{t('author:tolkien')}</code> <code>{t('year:1950-1970')}</code> <code>{t('is:unread')}</code> <code>{t('-genre:fantasy')}</code></span>
          <button type="button" className="btn btn-flat btn-small" onClick={() => setNaming(true)}>{t('Save this search')}</button>
        </p>
      )}

      {inGroup && (
        <div className="filters">
          <button type="button" className="chip" aria-label={t('Remove the filter: {name}', { name: groupName })} onClick={() => chooseGroup('')}>{groupName} <Icon name="close" size={14} /></button>
          {saved && <button type="button" className="btn btn-flat btn-icon" aria-label={t('Forget this search')} title={t('Forget this search')} onClick={() => { setSearches(forgetSearch(saved.name)); chooseGroup(''); }}><Icon name="trash" size={16} /></button>}
        </div>
      )}
      {ebooks.length > 0 && shown.length === 0 && !(text && inText) && (
        <EmptyState drawing={onShelf.length ? 'nothing' : 'shelf'} title={onShelf.length ? t('Nothing found') : t('This shelf is empty')} text={onShelf.length ? t('Try another word or format.') : t(shelf.empty ?? '')}>
          {hasCatalogs && text.trim() && !text.includes(':') && <Link to="/catalogs" state={{ find: text.trim() }} className="btn"><Icon name="globe" size={16} /> {t('Find on the internet')}</Link>}
        </EmptyState>
      )}

      {isShowcase && <Showcase books={ebooks} sorted={shown} withNames={withNames} onOpen={open} />}

      {!isShowcase && <div className="shelf-body">
      {isTable && shown.length > 0 && (
        <div className={`table-head${withRead ? '' : ' without-read'}${withSeries ? '' : ' without-series'}`}>
          {columns.map(([key, name, by]) => (by && !group.series
            ? <button key={key} type="button" className={`col-${key}`} aria-pressed={sort === by} onClick={() => setSort(sort === by ? 'recent' : by)}>{t(name)}</button>
            : <span key={key} className={`col-${key}`}>{t(name)}</span>))}
        </div>
      )}
      {sections.map(([name, list]) => <Fragment key={name ?? 'all'}>
      {name !== null && <h2 className="shelf-heading">{name || t('Nothing is known')} <span className="muted">{list.length}</span></h2>}
      <Glide order={orderOf(list)} className={`${isTable ? 'book-table' : view === 'list' ? 'shelf-list' : `shelf-grid covers-${covers}`}${withNames ? '' : ' without-names'}${withRead ? '' : ' without-read'}${withSeries ? '' : ' without-series'}${first ? ' shelf-first' : ''}`}>
        {list.map((book) => (isTable ? (
          <li key={book.id} data-book={book.id} className={`book${picked?.has(book.id) ? ' book-picked' : ''}${told?.id === book.id ? ' book-told' : ''}`} onDoubleClick={picked ? undefined : () => navigate(`/read/${book.id}`)}>
            <Link to={`/book/${book.id}`} className="book-row" {...pressing(book, `/book/${book.id}`)}>
              <span className="cover-place">{picked ? <span className={`table-mark${picked.has(book.id) ? ' on' : ''}`}>{picked.has(book.id) && <Icon name="check" size={16} />}</span> : <EbookCover book={book} />}</span>
              <span className="book-title">{softly(book.title)}</span>
              {withRead && <span className="col-read">{book.finished ? <span role="img" aria-label={t('Read to the end')}><Icon name="check" size={16} /></span> : book.position ? <><Bar book={book} />{readText(book)}</> : ''}</span>}
              <span className="book-author">{book.author}</span>
              {withSeries && <span className="col-series">{book.series && seriesLabel(book)}</span>}
              <span className="col-format">{FORMATS[book.format]}</span>
            </Link>
            {!picked && <MoreButton book={book} onMenu={setMenuOf} />}
          </li>
        ) : (
          <li key={book.id} data-book={book.id} className={`book${picked?.has(book.id) ? ' book-picked' : ''}`}>
            <Link to={`/read/${book.id}`} className="book-link" aria-label={openLabel(book)} title={withNames ? undefined : book.title} {...pressing(book, `/read/${book.id}`)}>
              <span className="cover-place"><EbookCover book={book} /></span>
            </Link>
            {/* the cover opens the book, the title tells about it */}
            <div className="book-under">
              <Link to={`/book/${book.id}`} className="book-info" tabIndex={picked ? -1 : undefined} {...pressing(book, `/book/${book.id}`)}>
                <span className={withNames ? 'book-names' : 'book-names only-heard'}>
                  <span className="book-title">{softly(book.title)}</span>
                  <span className="book-author">{book.author}</span>
                  {book.series && <span className="book-author">{seriesLabel(book)}</span>}
                </span>
                {withRead && (book.finished ? <span className="book-done"><Icon name="check" size={14} /> {t('Read to the end')}</span>
                  : book.position ? <span className="book-progress">{withNames && <Bar book={book} />}{readText(book)}</span>
                    : !withNames && <span className="book-done">{t('New')}</span>)}
              </Link>
              {!picked && <MoreButton book={book} onMenu={setMenuOf} />}
            </div>
            {!picked && <button
              type="button"
              className={`fav fav-star${book.favorite ? ' on' : ''}`}
              aria-pressed={book.favorite}
              aria-label={t('Favorite: {title}', book)}
              title={t('Favorite')}
              onClick={() => toggleFavorite(book)}
            >
              <Icon name="star" size={16} filled={book.favorite} />
            </button>}
            {picked && <span className={`fav fav-star pick-mark${picked.has(book.id) ? ' on' : ''}`} aria-hidden="true">{picked.has(book.id) && <Icon name="check" size={18} />}</span>}
          </li>
        )))}
      </Glide>
      </Fragment>)}
      </div>}

      {told && <BookPanel book={told} onOpen={open} onMenu={setMenuOf} onFavorite={toggleFavorite} />}

      {picked && (
        <div className="picked-bar" role="toolbar" aria-label={t('Selected books')}>
          <strong>{t('{count} selected', { count: picked.size })}</strong>
          <button type="button" className="btn btn-flat" onClick={() => setPicked(shown.every((b) => picked.has(b.id)) ? new Set() : new Set(shown.map((b) => b.id)))}>{t('Select all')}</button>
          {hasShelves && <button type="button" className="btn btn-flat" disabled={!picked.size} onClick={() => setShelving('picked')}><Icon name="library" size={16} /> {t('To a shelf')}</button>}
          {hasShelves && <button type="button" className="btn btn-flat" disabled={!picked.size} onClick={() => setArranging(true)}><Icon name="edit" size={16} /> {t('Edit')}</button>}
          {canFind && <button type="button" className="btn btn-flat" disabled={!picked.size} onClick={() => setFinding(ebooks.filter((b) => picked.has(b.id)))}><Icon name="search" size={16} /> {t('Find covers')}</button>}
          <button type="button" className="btn btn-flat" disabled={!picked.size} onClick={() => forPicked((book) => updateEbook(book.id, { favorite: true }))}><Icon name="star" size={16} /> {t('To favorites')}</button>
          <button type="button" className="btn btn-flat" disabled={!picked.size} onClick={() => forPicked((book) => updateEbook(book.id, { finished: true }))}><Icon name="check" size={16} /> {t('Mark as finished')}</button>
          <button type="button" className="btn btn-flat" disabled={!picked.size}
            onClick={() => confirm({
              title: t('Delete the selected books?'),
              text: `${hasTrash ? `${t('{count} books go to the trash with their bookmarks, comments and thoughts.', { count: picked.size })} ${howLong()}` : t('{count} books with all their bookmarks, comments and thoughts will be deleted.', { count: picked.size })}${folder ? ` ${t('Their files move to “.deleted” in your books folder.')}` : ''}`,
              action: t('Delete'),
              onYes: removePicked,
            })}
          ><Icon name="trash" size={16} /> {t('Delete')}</button>
          <button type="button" className="btn" onClick={() => setPicked(null)}>{t('Done')}</button>
        </div>
      )}

      {canSearchText && wanted.words && <TextResults query={wanted.words} books={ebooks} waiting={waiting} onFound={setInText} />}

      {choosing && (
        <FolderDialog folder={folder} onChanged={async () => { await loadFolder(); await load(); }} onClose={() => setChoosing(false)}
          onFolder={chooseMany}
          onCalibre={importCalibre}
        />
      )}

      {finding && <FindManyDialog books={finding} onDone={load} onClose={() => setFinding(null)} />}

      {shelving && (
        <AddToShelfDialog
          names={shelves}
          onChoose={async (name) => {
            setShelving(null);
            const put = (book) => arrangeBook(book.id, { series: book.series, seriesNumber: book.seriesNumber, shelves: [...new Set([...book.shelves, name])] });
            if (shelving === 'picked') return void await forPicked(put);
            await put(shelving).then(() => toast(t('The book is on the shelf “{name}”', { name }), { icon: 'check' }), (err) => toast(err.message));
            await load();
          }}
          onClose={() => setShelving(null)}
        />
      )}

      {arranging && (
        <ArrangeManyDialog
          count={picked.size}
          books={ebooks}
          onChoose={async (action) => {
            setArranging(false);
            const number = await forPicked(action);
            if (number) toast(t('Books changed: {number}', { number }), { icon: 'check' });
          }}
          onClose={() => setArranging(false)}
        />
      )}

      {naming && (
        <SaveSearchDialog
          query={text}
          onSave={(name) => {
            setSearches(saveSearch(name, text));
            setNaming(false);
            setSearch('');
            chooseGroup(`search:${name}`);
          }}
          onClose={() => setNaming(false)}
        />
      )}

      {menuOf && (
        <BookMenu
          book={menuOf}
          onAbout={() => navigate(`/book/${menuOf.id}`)}
          onFavorite={() => { setMenuOf(null); toggleFavorite(menuOf); }}
          onFinished={() => { setMenuOf(null); toggleFinished(menuOf); }}
          onShelf={hasShelves ? () => { setMenuOf(null); setShelving(menuOf); } : undefined}
          onFind={canFind ? () => { setMenuOf(null); setFinding([menuOf]); } : undefined}
          onSelect={() => { setMenuOf(null); setPicked(new Set([menuOf.id])); }}
          onEdit={() => { setMenuOf(null); setEditing(menuOf); }}
          onDelete={() => { setMenuOf(null); askToDelete(menuOf); }}
          onClose={() => setMenuOf(null)}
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
