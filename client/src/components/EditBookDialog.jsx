// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { arrangeBook, hasShelves, updateEbook } from '#api/libraryApi.js';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { seriesOf, shelvesOf } from '../utils/shelves.js';
import Dialog from './Dialog.jsx';

// books = the whole library, its shelves and series are offered here
export default function EditBookDialog({ book, books, onSaved, onClose }) {
  const { toast } = useApp();
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author ?? '');
  const [series, setSeries] = useState(book.series ?? '');
  const [number, setNumber] = useState(book.seriesNumber ?? '');
  const [shelves, setShelves] = useState(book.shelves ?? []);
  const [fresh, setFresh] = useState(''); // the name of a new shelf that is being written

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
      onSaved(saved);
    } catch (err) {
      toast(err.fields?.title ?? err.message);
    }
  }

  return (
    <Dialog title={t('Edit book')} onClose={onClose}>
      <form onSubmit={save}>
        <label>{t('Title')}<input autoFocus required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>{t('Author')}<input maxLength={300} value={author} onChange={(e) => setAuthor(e.target.value)} /></label>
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
