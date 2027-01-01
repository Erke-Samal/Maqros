// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { hasDictionaries } from '#api/dictionaryApi.js';
import { onSync } from '#api/folderApi.js';
import { saveDeck } from '#api/platform.js';
import { getReview, hasReview } from '#api/reviewApi.js';
import { deleteWord, getWordDeck, getWords, updateWord } from '#api/wordsApi.js';
import { hasTrash } from '#api/libraryApi.js';
import { inTrash } from '../utils/trash.js';
import DictionariesDialog from '../components/DictionariesDialog.jsx';
import EmptyState from '../components/EmptyState.jsx';
import FetchState from '../components/FetchState.jsx';
import Glide, { orderOf } from '../components/Glide.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader, { SearchField } from '../components/PageHeader.jsx';
import Sentence from '../components/Sentence.jsx';
import Popover from '../components/Popover.jsx';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { findIn } from '../utils/spelling.js';
import { languageName } from '../reader/translator.js';
import { finishTrash, onRestored, restoreNote, trashNote, withoutTrash } from '../utils/noteTrash.js';
import { compareTitles } from '../utils/titles.js';
import { useKept } from '../utils/kept.js';
import './words.css';

const SORTS = {
  new: { label: 'New first' }, // as the program gives them
  word: { label: 'By alphabet', order: (a, b) => compareTitles(a.word, b.word) },
  book: { label: 'By book', order: (a, b) => compareTitles(a.bookTitle ?? '', b.bookTitle ?? '') || compareTitles(a.word, b.word) },
  empty: { label: 'Without a translation first', order: (a, b) => Boolean(a.translation) - Boolean(b.translation) },
};
const PART = 60; // a phone cannot draw a thousand fields at once

function WordRow({ word, onSaved, onDelete }) {
  const { toast } = useApp();
  const [draft, setDraft] = useState(word.translation ?? '');

  // saved when I leave the field or press Enter
  async function save() {
    if (draft.trim() === (word.translation ?? '')) return;
    try {
      onSaved(await updateWord(word.id, draft));
    } catch (err) {
      toast(err.fields?.translation ?? err.message);
    }
  }

  return (
    <li className="word">
      <div>
        <strong lang={word.lang || undefined}>{word.word}</strong>
        <input value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} placeholder={t('Add a translation')} aria-label={t('Translation of {word}', word)} />
        <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('Delete {title}', { title: word.word })} title={t('Delete')} onClick={() => onDelete(word)}><Icon name="trash" size={15} /></button>
      </div>
      {word.sentence && <p lang={word.lang || undefined}><Sentence text={word.sentence} word={word.word} /></p>}
      <small>
        {[languageName(word.lang), word.bookTitle].filter(Boolean).join(' · ')}
        {word.ebookId && word.position && <Link to={`/read/${word.ebookId}?at=${encodeURIComponent(word.position)}`}>{t('Go to page')}</Link>}
      </small>
    </li>
  );
}

export default function WordsPage() {
  const { toast } = useApp();
  const [words, setWords] = useKept('words', []);
  const [status, setStatus] = useKept('words-status', 'loading');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [book, setBook] = useState('');
  const [sort, setSort] = useState('new');
  const [count, setCount] = useState(PART);
  const [toReview, setToReview] = useKept('words-due', 0);
  const [choosing, setChoosing] = useState(false); // the dialog with the dictionaries

  const load = useCallback(async () => {
    try {
      setWords(withoutTrash(await getWords()));
      setToReview((await getReview()).length);
      setStatus('ready');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }, [setWords, setStatus, setToReview]);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);
  useEffect(() => onRestored(load), [load]);

  // it goes away at once and is really deleted when the message with "Undo" is gone
  function remove({ id, word }) {
    trashNote(id, () => deleteWord(id), (err) => toast(err.message));
    setWords((prev) => prev.filter((w) => w.id !== id));
    toast(hasTrash ? inTrash(t('In the trash: {title}', { title: word })) : t('Deleted: {title}', { title: word }), { icon: 'trash', label: t('Undo'), onClick: () => restoreNote(id), onEnd: () => finishTrash(id).then(() => getReview()).then((due) => setToReview(due.length), () => {}) });
  }

  const books = [...new Set(words.map((w) => w.bookTitle).filter(Boolean))].sort();
  const shown = [...findIn(words.filter((w) => !book || w.bookTitle === book), (w) => [w.word, w.translation, w.sentence].join(' '), search)];
  if (SORTS[sort].order) shown.sort(SORTS[sort].order);

  return (
    <section>
      <PageHeader title={t('Words')} count={status === 'ready' ? shown.length : undefined}>
        <SearchField value={search} onChange={setSearch} placeholder={t('Search words')} />
        <div className="page-icons">
          <Popover quiet icon="filter" label={t('Order and filter')} mark={Boolean(book)}>
            <label className="field">
              {t('Sort')}
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                {Object.entries(SORTS).map(([id, { label }]) => <option key={id} value={id}>{t(label)}</option>)}
              </select>
            </label>
            {books.length > 1 && (
              <label className="field">
                {t('Book')}
                <select value={book} onChange={(e) => setBook(e.target.value)}>
                  <option value="">{t('All books')}</option>
                  {books.map((title) => <option key={title}>{title}</option>)}
                </select>
              </label>
            )}
          </Popover>
          <Popover quiet icon="more" label={t('More')}>
            {(close) => (
              <div className="book-menu">
                {hasDictionaries && <button type="button" onClick={() => { close(); setChoosing(true); }}><Icon name="library" size={18} /> {t('Offline dictionaries')}</button>}
                <button type="button" disabled={!words.length} onClick={() => { close(); getWordDeck().then((deck) => saveDeck('Maqros words.apkg', deck)).catch((err) => toast(err.message)); }}><Icon name="download" size={18} /> {t('Cards for Anki')}</button>
              </div>
            )}
          </Popover>
        </div>
        {hasReview && toReview > 0 && <Link className="btn btn-primary" to="/words/review">{t('Review {number}', { number: toReview })}</Link>}
      </PageHeader>

      {choosing && <DictionariesDialog onClose={() => setChoosing(false)} />}

      {status !== 'ready' && <FetchState status={status} error={error} onRetry={load} what="your words" />}
      {status === 'ready' && shown.length === 0 && (
        <EmptyState drawing={words.length ? 'nothing' : 'words'} title={words.length ? t('Nothing found') : t('No words yet')} text={!words.length && t('Select a word in a book, press Translate, then Save word.')} />
      )}
      <Glide order={orderOf(shown.slice(0, count))} className="words">
        {shown.slice(0, count).map((word) => (
          <WordRow key={word.id} word={word} onSaved={(saved) => setWords((prev) => prev.map((w) => (w.id === saved.id ? saved : w)))} onDelete={remove} />
        ))}
      </Glide>
      {shown.length > count && <button type="button" className="btn more-words" onClick={() => setCount(count + PART)}>{t('Show more')}</button>}
    </section>
  );
}
