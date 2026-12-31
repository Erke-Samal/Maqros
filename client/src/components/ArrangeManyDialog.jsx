// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the same author, series, language or genres for several books. an empty field changes nothing
import { useState } from 'react';
import { arrangeBook, describeBook, getAbout, updateEbook } from '#api/libraryApi.js';
import { locale, t } from '../i18n/index.js';
import { LANGUAGE_CODES, languageName } from '../utils/categories.js';
import { seriesOf } from '../utils/shelves.js';
import Dialog from './Dialog.jsx';

// what has to be done with one book. index = its place among the selected ones
async function change(book, index, { author, series, numbers, language, genres }) {
  if (author) await updateEbook(book.id, { title: book.title, author });
  if (series) await arrangeBook(book.id, { series, seriesNumber: numbers ? index + 1 : book.seriesNumber, shelves: book.shelves });
  if (language || genres.length) {
    await describeBook(book.id, {
      language: language || book.language || '',
      year: book.year,
      publisher: book.publisher ?? '',
      about: (await getAbout(book.id)) ?? '',
      genres: [...new Set([...book.genres, ...genres])],
    });
  }
}

// onChoose(action), action(book, index) is called for every selected book
export default function ArrangeManyDialog({ count, books, onChoose, onClose }) {
  const [author, setAuthor] = useState('');
  const [series, setSeries] = useState('');
  const [numbers, setNumbers] = useState(false);
  const [language, setLanguage] = useState('');
  const [genres, setGenres] = useState('');
  const fields = { author: author.trim(), series: series.trim(), numbers, language, genres: genres.split(/[,;]/).map((genre) => genre.trim()).filter(Boolean) };
  const empty = !fields.author && !fields.series && !language && !fields.genres.length;
  return (
    <Dialog title={t('Edit the selected books')} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onChoose((book, index) => change(book, index, fields)); }}>
        <p className="muted">{t('{count} selected', { count })}. {t('An empty field changes nothing.')}</p>
        <label>{t('Author')}<input autoFocus name="author" maxLength={300} value={author} onChange={(e) => setAuthor(e.target.value)} /></label>
        <label>{t('Series')}<input name="series" list="series-for-many" maxLength={300} value={series} onChange={(e) => setSeries(e.target.value)} /></label>
        <datalist id="series-for-many">{seriesOf(books).map((name) => <option key={name} value={name} />)}</datalist>
        {fields.series && (
          <label className="switch">
            <input type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} />
            {t('Number them 1, 2, 3 in the order on the screen')}
          </label>
        )}
        <label>{t('Language')}
          <select name="language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">—</option>
            {LANGUAGE_CODES.map((code) => <option key={code} value={code}>{languageName(code, locale())}</option>)}
          </select>
        </label>
        <label>{t('Add genres, with commas between them')}<input name="genres" value={genres} onChange={(e) => setGenres(e.target.value)} /></label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={empty}>{t('Save')}</button>
        </div>
      </form>
    </Dialog>
  );
}
