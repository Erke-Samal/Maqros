// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { addCatalog, addDownload, catalogCover, deleteCatalog, downloadBook, getCatalogs, openCatalog, readDownload, searchCatalog, searchFree } from '#api/catalogApi.js';
import { getEbooks, uploadCover } from '#api/libraryApi.js';
import { MAX_MB } from '#api/platform.js';
import BookCover from '../components/BookCover.jsx';
import Dialog from '../components/Dialog.jsx';
import EmptyState from '../components/EmptyState.jsx';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader, { SearchField } from '../components/PageHeader.jsx';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { inspectBook, whyNot } from '../reader/engine.js';
import { findFree } from '../utils/freeBooks.js';
import { keep } from '../utils/kept.js';
import useBack from '../utils/useBack.js';
import './catalogs.css';

const FREE = { id: 'free', title: '' }; // the answer of all free libraries together
const EXAMPLE = { name: 'Project Gutenberg', url: 'https://www.gutenberg.org/ebooks.opds/' };
const LABELS = { epub: 'EPUB', fb2: 'FB2', 'fb2.zip': 'FB2', azw3: 'AZW3', mobi: 'MOBI', pdf: 'PDF', djvu: 'DjVu', cbz: 'CBZ', cbr: 'CBR', cb7: 'CB7', cbt: 'CBT', docx: 'DOCX', odt: 'ODT', rtf: 'RTF', chm: 'CHM', pdb: 'PDB', md: 'Markdown', html: 'HTML', txt: 'TXT' };

// they live until the app is closed, so after a book the reader is on the same page of the catalog
let lastTrail = []; // [{ catalog, page }]
const taken = new Map(); // link -> the id of the book, or '' when it was here before
const allowed = {}; // catalog -> other sites

export default function CatalogsPage() {
  const { toast, confirm } = useApp();
  const [catalogs, setCatalogs] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null); // 'page' or the link of a book that is coming
  const [adding, setAdding] = useState(false);
  const [words, setWords] = useState('');
  const { state } = useLocation();
  // the words of another search can have an answer here already
  const [trail, setTrail] = useState(() => (state?.find && lastTrail[0]?.page.title !== state.find ? [] : lastTrail));
  const alive = useRef(true);
  const place = trail.at(-1);

  function go(next) {
    lastTrail = next;
    setTrail(next);
    setWords('');
    window.scrollTo(0, 0);
  }
  const back = () => go(trail.slice(0, -1));
  useBack(trail.length > 0, back);

  async function load() {
    try {
      setCatalogs(await getCatalogs());
      setStatus('ready');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }
  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, []);

  // a link can lead to another site, then the reader decides
  async function visit(key, action) {
    const hosts = (allowed[key] ??= []);
    try {
      return await action(hosts);
    } catch (err) {
      const { host } = err.fields ?? {};
      if (err.status !== 403 || !host || hosts.includes(host)) throw err;
      const yes = await new Promise((answer) => confirm({
        title: t('Go to another site?'),
        text: t('This link of the catalog leads to {host}. That site will see your address on the internet.', { host }),
        action: t('Go to the site'),
        calm: true,
        onYes: () => answer(true),
        onNo: () => answer(false),
      }));
      if (!yes) return null;
      hosts.push(host);
      return visit(key, action);
    }
  }

  async function run(name, action) {
    if (busy !== null) return;
    setBusy(name);
    try {
      await action();
    } catch (err) {
      toast(err.message);
    }
    if (alive.current) setBusy(null);
  }

  const show = (catalog, ask) => run('page', async () => {
    const page = await visit(catalog.id, ask);
    if (page && alive.current) go([...(place ? trail : []), { catalog, page }]);
  });
  const open = (catalog, link) => show(catalog, (hosts) => openCatalog(catalog.id, link, hosts));

  function search(e) {
    e.preventDefault();
    if (words.trim()) show(place.catalog, (hosts) => searchCatalog(place.catalog.id, place.page.search, words, hosts));
  }

  const find = (text) => run('free', async () => {
    const found = await findFree(text, searchFree);
    if (alive.current) go([{ catalog: FREE, page: { ...found, title: text, next: null, search: null } }]);
  });
  // the words were already written in another search
  useEffect(() => {
    if (state?.find && trail[0]?.page.title !== state.find) find(state.find);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.find]);

  const more = () => run('page', async () => {
    const { catalog, page } = place;
    const next = await visit(catalog.id, (hosts) => openCatalog(catalog.id, page.next, hosts));
    if (!next || !alive.current) return;
    // a catalog can name the same page as the next one for ever
    const entries = [...page.entries, ...next.entries];
    lastTrail = [...trail.slice(0, -1), { catalog, page: { ...page, entries, next: next.entries.length ? next.next : null } }];
    setTrail(lastTrail);
  });

  const take = (entry, { link }) => run(link, async () => {
    const id = entry.library ?? place.catalog.id;
    const file = await visit(id, (hosts) => downloadBook(id, link, hosts));
    if (!file) return;
    if (file.size > MAX_MB * 1024 * 1024) throw new Error(t('more than {size} MB', { size: MAX_MB }));
    const info = await readDownload(file).then(inspectBook).catch((err) => {
      throw whyNot(err);
    });
    try {
      // the catalog knows the names better than most files
      const book = await addDownload(file, { title: entry.title, author: entry.author ?? info.author });
      if (info.cover) await uploadCover(book.id, info.cover).catch(() => {}); // the book is already saved
      taken.set(link, book.id);
      await getEbooks().then((books) => keep('ebooks', books)).catch(() => {}); // the library opens with the new book, not empty for a moment
      toast(t('{count} books added', { count: 1 }), { icon: 'check' });
    } catch (err) {
      if (err.status !== 409) throw err;
      taken.set(link, '');
      toast(err.message);
    }
  });

  return (
    <section>
      <PageHeader title={place && place.catalog !== FREE ? place.page.title || place.catalog.title : t('Find books')}>
        {place ? (
          <>
            {place.page.search !== null && (
              <form onSubmit={search} role="search"><SearchField value={words} onChange={setWords} placeholder={t('Search the catalog')} /></form>
            )}
            <button type="button" className="btn" onClick={back}><Icon name="back" size={16} /> {t('Back')}</button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> {t('Add a catalog')}</button>
        )}
      </PageHeader>
      {(!place || place.catalog === FREE) && (
        <form className="find-free" role="search" onSubmit={(e) => { e.preventDefault(); const text = new FormData(e.target).get('free').trim(); if (text) find(text); }}>
          <div>
            <input key={place?.page.title ?? ''} name="free" type="search" maxLength={200} defaultValue={place?.page.title ?? state?.find ?? ''} placeholder={t('Title or author')} aria-label={t('Find a free book on the internet')} />
            <button type="submit" className="btn btn-primary" disabled={busy !== null}>{busy === 'free' ? <span className="spinner" /> : <Icon name="search" size={16} />} {t('Find')}</button>
          </div>
          <p className="muted">{t('Your words go to Project Gutenberg and Wikisource. Both give free books that are legal to download. Maqros checks that the file is a book with no programs inside. This does not replace an antivirus.')}</p>
        </form>
      )}
      {place?.page.meant && <p className="muted" role="status">{t('Found by the words: {words}', { words: place.page.meant })}</p>}
      {place?.page.silent?.length > 0 && <p className="muted" role="status">{t('No answer now: {names}', { names: place.page.silent.join(', ') })}</p>}
      {busy === 'page' && <p className="uploading" role="status"><span className="spinner" /> {t('Asking the catalog…')}</p>}

      {!place && status !== 'ready' && <FetchState status={status} error={error} onRetry={load} what="your catalogs" />}
      {!place && <h2 className="catalogs-title">{t('Your catalogs')}</h2>}
      {!place && status === 'ready' && catalogs.length === 0 && (
        <EmptyState drawing="globe" title={t('No catalogs yet')} text={t('An OPDS catalog is a library on the internet, or calibre on your computer at home. Maqros asks only the catalogs that you add.')} />
      )}
      {!place && (
        <ul className="catalogs">
          {catalogs.map((catalog) => (
            <li key={catalog.id}>
              <Icon name="globe" />
              <button type="button" className="catalog-info catalog-open" onClick={() => open(catalog)}>
                <strong>{catalog.title}</strong>
                <span className="muted">{catalog.url}</span>
              </button>
              <button
                type="button"
                className="btn btn-flat btn-icon"
                aria-label={t('Delete {title}', catalog)}
                title={t('Delete')}
                onClick={() => confirm({
                  title: t('Delete this catalog?'),
                  text: t('The books that you have taken from it stay in the library.'),
                  action: t('Delete'),
                  onYes: () => deleteCatalog(catalog.id).then(load).catch((err) => toast(err.message)),
                })}
              >
                <Icon name="trash" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {place && place.page.entries.length === 0 && <EmptyState drawing="nothing" title={t('Nothing found')} text={place.catalog === FREE && t('These libraries have mostly old books whose authors died long ago. Buy a new book in a shop and drop its file into the library.')} />}
      {place && (
        <ul className="catalogs">
          {place.page.entries.map((entry, i) => (entry.open !== null ? (
            <li key={i}>
              <button type="button" className="catalog-info catalog-open" onClick={() => open(place.catalog, entry.open)}>
                <strong>{entry.title}</strong>
                {(entry.author || entry.summary) && <span className="muted catalog-about">{entry.author || entry.summary}</span>}
              </button>
              <Icon name="next" size={16} />
            </li>
          ) : (
            <li key={i} className="catalog-book">
              <span className="catalog-cover"><BookCover title={entry.title} author={entry.author} label={entry.title} photo={entry.cover === null ? null : catalogCover(entry.cover)} /></span>
              <div className="catalog-info">
                <strong>{entry.title}</strong>
                {entry.author && <span>{entry.author}</span>}
                {entry.from && <span className="muted">{entry.from}</span>}
                {entry.summary && <span className="muted catalog-about" title={entry.summary}>{entry.summary}</span>}
                <span className="catalog-files">
                  {entry.files.map((file) => {
                    const id = taken.get(file.link);
                    if (id) return <Link key={file.link} className="btn btn-primary btn-small" to={`/read/${id}`}>{t('Open')}</Link>;
                    if (id === '') return <span key={file.link} className="muted">{LABELS[file.format]}: {t('already in the library')}</span>;
                    return (
                      <button key={file.link} type="button" className="btn btn-small" disabled={busy !== null} onClick={() => take(entry, file)}>
                        {busy === file.link ? <span className="spinner" /> : <Icon name="download" size={14} />} {LABELS[file.format]}
                      </button>
                    );
                  })}
                </span>
              </div>
            </li>
          )))}
        </ul>
      )}
      {place && place.page.next !== null && <button type="button" className="btn catalog-more" disabled={busy !== null} onClick={more}>{t('Show more')}</button>}

      {adding && <AddCatalog visit={visit} onClose={() => setAdding(false)} onAdded={async (catalog) => { setAdding(false); await load(); open(catalog); }} />}
    </section>
  );
}

function AddCatalog({ visit, onAdded, onClose }) {
  const [form, setForm] = useState({ url: '', user: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = (name) => ({ value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }) });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const catalog = await visit(form.url, (hosts) => addCatalog(form, hosts));
      if (catalog) return onAdded(catalog);
    } catch (err) {
      setError(err.fields?.url ?? err.message);
    }
    setBusy(false);
  }

  return (
    <Dialog title={t('Add a catalog')} onClose={() => !busy && onClose()}>
      <form onSubmit={save}>
        <label>{t('Address of the catalog')}<input name="url" autoFocus required maxLength={2000} inputMode="url" autoCapitalize="off" spellCheck="false" placeholder="https://" {...field('url')} /></label>
        <p className="muted">
          {t('For example:')} <button type="button" className="btn btn-flat btn-small" onClick={() => setForm({ ...form, url: EXAMPLE.url })}>{EXAMPLE.name}</button>
        </p>
        <label>{t('Name, if the catalog asks for it')}<input name="user" maxLength={300} autoComplete="off" autoCapitalize="off" {...field('user')} /></label>
        <label>{t('Password')}<input name="password" type="password" maxLength={300} autoComplete="off" {...field('password')} /></label>
        <p className="muted">{t('The password is kept on this device as ordinary text and goes only to this catalog.')}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t('Asking the catalog…') : t('Add')}</button>
        </div>
      </form>
    </Dialog>
  );
}
