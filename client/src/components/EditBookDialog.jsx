// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { canFind } from '#api/finderApi.js';
import { arrangeBook, describeBook, getAbout, hasShelves, updateEbook, uploadCover } from '#api/libraryApi.js';
import { useApp } from '../context/AppContext.js';
import { locale, t } from '../i18n/index.js';
import { shrinkCover } from '../reader/engine.js';
import { LANGUAGE_CODES, languageCode, languageName } from '../utils/categories.js';
import { isAndroid } from '../utils/device.js';
import { seriesOf, shelvesOf } from '../utils/shelves.js';
import CoverChoice from './CoverChoice.jsx';
import Dialog from './Dialog.jsx';
import FindBook from './FindBook.jsx';

// books = the whole library, its shelves and series are offered here
export default function EditBookDialog({ book, books, onSaved, onClose }) {
  const { toast } = useApp();
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author ?? '');
  const [series, setSeries] = useState(book.series ?? '');
  const [number, setNumber] = useState(book.seriesNumber ?? '');
  const [shelves, setShelves] = useState(book.shelves ?? []);
  const [fresh, setFresh] = useState(''); // the name of a new shelf that is being written

  const [details, setDetails] = useState({
    language: languageCode(book.language), year: book.year ?? '', publisher: book.publisher ?? '', genres: (book.genres ?? []).join(', '), about: '',
  });
  const [changed, setChanged] = useState(false); // the details are saved only then
  const describe = (name) => (e) => {
    setDetails({ ...details, [name]: e.target.value });
    setChanged(true);
  };
  const [aboutReady, setAboutReady] = useState(false);
  useEffect(() => {
    if (!hasShelves) return;
    getAbout(book.id).then((about) => {
      setDetails((prev) => ({ ...prev, about: about ?? '' }));
      setAboutReady(true);
    }).catch(() => {});
  }, [book.id]);

  const [open, setOpen] = useState(false); // are the details shown
  const [cover, setCover] = useState(null); // { status, jpeg, url } of a found cover, it is saved with the rest
  const choice = useRef(0); // of the cover
  const taken = useRef(0); // of the book
  useEffect(() => () => cover?.url && URL.revokeObjectURL(cover.url), [cover]);

  // the title and the author are replaced, of the rest only what was empty
  async function take(found) {
    const mine = ++taken.current;
    setTitle(found.title);
    if (found.author) setAuthor(found.author);
    setOpen(true);
    const fill = (more) => {
      setDetails((prev) => ({ ...prev, ...Object.fromEntries(Object.entries(more).filter(([name, value]) => value && !prev[name])) }));
      setChanged(true);
    };
    fill({ language: languageCode(found.language), year: found.year, genres: found.genres.join(', ') });
    found.about.then((about) => mine === taken.current && about && fill({ about }));
    if (found.cover) await takeCover(found.cover);
    else keepCover();
  }
  async function takeCover(coming) {
    const mine = ++choice.current;
    setCover({ status: 'loading' });
    try {
      const jpeg = await shrinkCover(await coming);
      if (mine === choice.current) setCover({ status: 'ready', jpeg, url: URL.createObjectURL(jpeg) });
    } catch {
      if (mine === choice.current) setCover({ status: 'error' });
    }
  }
  function pickCover(jpeg) {
    choice.current += 1;
    setCover({ status: 'ready', jpeg, url: URL.createObjectURL(jpeg) });
  }
  function keepCover() {
    choice.current += 1;
    setCover(null);
  }

  const names = [...new Set([...shelvesOf(books), ...shelves])];
  const withFresh = () => [...new Set([...shelves, fresh.trim()])].filter(Boolean);
  const toggle = (name) => setShelves(shelves.includes(name) ? shelves.filter((other) => other !== name) : [...shelves, name]);
  function addFresh() {
    setShelves(withFresh());
    setFresh('');
  }

  async function save(e) {
    e.preventDefault();
    try {
      let saved = await updateEbook(book.id, { title, author });
      if (hasShelves) saved = await arrangeBook(book.id, { series, seriesNumber: number === '' ? null : Number(number), shelves: withFresh() });
      if (changed) {
        const { language, year, publisher, genres, about } = details;
        saved = await describeBook(book.id, { language, year: Number(year) || null, publisher, about, genres: genres.split(/[,;]/) });
      }
      if (cover?.jpeg) {
        await uploadCover(book.id, cover.jpeg);
        saved = { ...saved, hasCover: true };
      }
      onSaved(saved);
    } catch (err) {
      toast(err.fields?.title ?? err.message);
    }
  }

  return (
    <Dialog title={t('Edit book')} onClose={onClose}>
      <form onSubmit={save}>
        <label>{t('Title')}<input autoFocus={!isAndroid} required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>{t('Author')}<input maxLength={300} value={author} onChange={(e) => setAuthor(e.target.value)} /></label>
        {canFind && <FindBook title={title} author={author} onFound={take} onCover={takeCover} />}
        <CoverChoice book={book} title={title} author={author} onPick={pickCover} />
        {cover && (
          <div className="new-cover" role="status">
            {cover.url && <img src={cover.url} alt={t('New cover')} />}
            {cover.status === 'loading' && <span className="muted">{t('The cover is coming…')}</span>}
            {cover.status === 'error' && <span className="muted">{t('The cover did not come')}</span>}
            {cover.status !== 'error' && <button type="button" className="btn btn-flat btn-small" onClick={keepCover}>{t('Leave the cover as it was')}</button>}
          </div>
        )}
        {hasShelves && (
          <>
            <div className="series-fields">
              <label>{t('Series')}<input name="series" list="all-series" maxLength={300} value={series} onChange={(e) => setSeries(e.target.value)} /></label>
              <label>{t('Number')}<input name="number" type="number" step="any" min="0" value={number} onChange={(e) => setNumber(e.target.value)} /></label>
            </div>
            <datalist id="all-series">{seriesOf(books).map((name) => <option key={name} value={name} />)}</datalist>
            <fieldset className="shelf-names">
              <legend>{t('Shelves')}</legend>
              {names.map((name) => <button key={name} type="button" aria-pressed={shelves.includes(name)} onClick={() => toggle(name)}>{name}</button>)}
              <input
                name="shelf"
                maxLength={100}
                value={fresh}
                placeholder={t('New shelf')}
                aria-label={t('New shelf')}
                onChange={(e) => setFresh(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || !fresh.trim() || e.nativeEvent.isComposing) return;
                  e.preventDefault(); // the dialog stays open for one more
                  addFresh();
                }}
              />
            </fieldset>
            <details className="book-details" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
              <summary>{t('Language, year, genres, description')}</summary>
              <div className="details-fields">
                <label>{t('Language')}
                  <select name="language" value={details.language} disabled={!aboutReady} onChange={describe('language')}>
                    <option value="">—</option>
                    {[...new Set([details.language, ...LANGUAGE_CODES])].filter(Boolean).map((code) => <option key={code} value={code}>{languageName(code, locale())}</option>)}
                  </select>
                </label>
                <label>{t('Year')}<input name="year" type="number" min="1" max="9999" disabled={!aboutReady} value={details.year} onChange={describe('year')} /></label>
              </div>
              <label>{t('Publisher')}<input name="publisher" maxLength={300} disabled={!aboutReady} value={details.publisher} onChange={describe('publisher')} /></label>
              <label>{t('Genres, with commas between them')}<input name="genres" disabled={!aboutReady} value={details.genres} onChange={describe('genres')} /></label>
              <label>{t('Description')}<textarea name="about" rows={4} maxLength={10000} disabled={!aboutReady} value={details.about} onChange={describe('about')} /></label>
            </details>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn btn-primary">{t('Save')}</button>
        </div>
      </form>
    </Dialog>
  );
}
