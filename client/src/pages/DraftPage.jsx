// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one text of the reader: a sheet, a thin line over it and the buttons under it. everything is saved by itself
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { deleteDraft, getDraft, saveDraft } from '#api/draftApi.js';
import { onSync } from '#api/folderApi.js';
import { deleteEbook, getEbook, uploadEbook } from '#api/libraryApi.js';
import { saveFile } from '#api/platform.js';
import { EditorState, TextSelection } from 'prosemirror-state';
import { howLong, inTrash } from '../utils/trash.js';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import Popover from '../components/Popover.jsx';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { finishTrash, restoreNote, trashNote } from '../utils/noteTrash.js';
import usePullDown from '../utils/usePullDown.js';
import AskDialog from '../writing/AskDialog.jsx';
import { fileName, makeEpub, makeWebPage } from '../writing/book.js';
import { goTo, loadMath, loadMathFont, math, openEditor, pictureOf, shownState } from '../writing/editor.js';
import { firstDoc, KINDS, kindOf, numbersOf, styleOf } from '../writing/kinds.js';
import { countWords, headingsOf, readDoc, schema, startOf } from '../writing/schema.js';
import Tools from '../writing/Tools.jsx';
import './writing.css';

const QUIET = 800; // ms without a letter, then it is saved
const AUTHOR = 'last-author';

export default function DraftPage() {
  const { draftId: id } = useParams();
  const [params] = useSearchParams();
  const { toast, confirm } = useApp();
  const navigate = useNavigate();
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [about, setAbout] = useState(null); // { kind, title, author, bookId }
  const [shown, setShown] = useState(null); // what the buttons show
  const [words, setWords] = useState(0);
  const [saved, setSaved] = useState(''); // '', 'saving', 'saved' or 'failed'
  const [ask, setAsk] = useState(null); // { what, attrs, old }
  const [busy, setBusy] = useState(false);
  const [heads, setHeads] = useState([]);
  const pull = usePullDown();
  const place = useRef(null);
  const title = useRef(null);
  const view = useRef(null);
  const first = useRef(null); // the document the sheet opens with
  const now = useRef(null); // about, for what happens outside of a render
  const dirty = useRef(false);
  const gone = useRef(false);
  const timer = useRef(null);
  const line = useRef(Promise.resolve()); // one save after another
  const last = useRef(''); // the body that is in the database

  const save = useCallback(() => {
    clearTimeout(timer.current);
    line.current = line.current.then(async () => {
      if (!dirty.current || gone.current || !view.current) return;
      dirty.current = false;
      setSaved('saving');
      const { doc } = view.current.state;
      const body = JSON.stringify(doc.toJSON());
      const count = countWords(doc);
      setWords(count);
      setHeads(headingsOf(doc));
      try {
        await saveDraft({ id, ...now.current, title: now.current.title.trim(), author: now.current.author.trim(), body, start: startOf(doc), words: count });
        last.current = body;
        setSaved(dirty.current ? '' : 'saved');
      } catch (err) {
        dirty.current = true; // the next letter tries again
        setSaved('failed');
        toast(err.message);
      }
    });
    return line.current;
  }, [id, toast]);

  const touch = useCallback(() => {
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, QUIET);
  }, [save]);

  const change = (more) => {
    now.current = { ...now.current, ...more };
    setAbout(now.current);
    touch();
  };

  const load = useCallback(async () => {
    try {
      let draft = await getDraft(id).catch((err) => {
        if (err.status !== 404 || !params.get('new')) throw err;
        return null;
      });
      if (!draft) {
        const { id: kind } = kindOf(params.get('new'));
        draft = { kind, title: '', author: localStorage.getItem(AUTHOR) ?? '', bookId: null, body: firstDoc(kind) };
      }
      const doc = readDoc(draft.body);
      last.current = draft.body;
      now.current = { kind: draft.kind, title: draft.title, author: draft.author, bookId: draft.bookId };
      setAbout(now.current);
      setWords(countWords(doc));
      setHeads(headingsOf(doc));
      first.current = doc;
      if (view.current) view.current.updateState(EditorState.create({ doc, plugins: view.current.state.plugins }));
      setStatus('ready');
    } catch (err) {
      setError(err instanceof RangeError || err instanceof SyntaxError ? t('This text is damaged or was made by a newer version') : err.message);
      setStatus('error');
    }
  }, [id, params]);
  useEffect(() => { load(); }, [load]);

  // written on another device. what is written here and not saved yet is newer
  useEffect(() => onSync(async () => {
    if (dirty.current || !view.current) return;
    const draft = await getDraft(id).catch(() => null);
    if (draft && !dirty.current && (draft.body !== last.current || draft.title !== now.current.title.trim())) load();
  }), [id, load]);

  useEffect(() => {
    if (status !== 'ready') return;
    const sheet = openEditor(place.current, first.current, {
      label: t('Text'),
      onChange(state, written) {
        setShown((old) => {
          const next = shownState(state);
          return JSON.stringify(old) === JSON.stringify(next) ? old : next;
        });
        if (written) touch();
      },
      onOpen: (what, attrs) => setAsk({ what, attrs, old: true }),
      onPictures: (files) => pictures.current(files),
    });
    view.current = sheet;
    if (!now.current.title) title.current.focus();
    return () => {
      save().then(() => { // the last letters are still in it
        if (view.current === sheet) view.current = null;
        sheet.destroy();
      });
    };
  }, [status, save, touch]);

  useEffect(() => {
    const onHide = () => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', save);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', save);
    };
  }, [save]);

  function run(command) {
    const sheet = view.current;
    command(sheet.state, sheet.dispatch, sheet);
    sheet.focus();
  }

  // a line after it, so there is always a place to write further
  const put = (name, attrs) => (state, dispatch) => {
    const node = schema.nodes[name].create(attrs);
    const tr = state.tr.replaceSelectionWith(node, false);
    if (!node.isInline) {
      const { $to } = tr.selection;
      const end = $to.depth ? $to.after(1) : $to.pos;
      if (end >= tr.doc.content.size && tr.doc.lastChild.type !== schema.nodes.paragraph) {
        tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.atEnd(tr.doc));
      }
    }
    dispatch(tr.scrollIntoView());
    return true;
  };

  const pictures = useRef(null);
  pictures.current = async (files) => {
    for (const file of files) {
      try {
        const src = await pictureOf(file);
        run(put('picture', { src }));
      } catch {
        toast(t('Could not open the picture {name}', { name: file.name }));
      }
    }
  };

  function answer(attrs, big) {
    const { what, old } = ask;
    setAsk(null);
    if (what === 'link') {
      run((state, dispatch) => {
        const { link } = schema.marks;
        let { from, to } = state.selection;
        if (from === to) { // the cursor stands in a link: all of it, else the address is written
          const { $from } = state.selection;
          const { parent, parentOffset } = $from;
          const found = [parent.childBefore(parentOffset), parent.childAfter(parentOffset)].find(({ node }) => node && link.isInSet(node.marks));
          if (!found) {
            if (!attrs) return true;
            dispatch(state.tr.replaceSelectionWith(schema.text(attrs.href.replace(/^(https?:\/\/|mailto:)/, ''), [link.create(attrs)]), false));
            return true;
          }
          from = $from.start() + found.offset;
          to = from + found.node.nodeSize;
        }
        const tr = state.tr.removeMark(from, to, link);
        dispatch(attrs ? tr.addMark(from, to, link.create(attrs)) : tr);
        return true;
      });
      return;
    }
    if (!attrs) return run((state, dispatch) => { dispatch(state.tr.deleteSelection()); return true; });
    const name = what === 'formula' || what === 'small_formula' ? (big ? 'formula' : 'small_formula') : what;
    if (old && name === what) return run((state, dispatch) => { dispatch(state.tr.setNodeMarkup(state.selection.from, null, attrs)); return true; });
    run(put(name, attrs));
  }

  const file = { id, ...about, title: about?.title.trim() || t('Without a title'), author: about?.author.trim(), day: new Date().toISOString().slice(0, 10) };

  // what can fail on the way shows a message, nothing happens twice
  async function work(action) {
    if (busy) return;
    setBusy(true);
    try {
      await save();
      await loadMath();
      const { doc } = view.current.state;
      const formulas = JSON.stringify(doc).includes('"tex"');
      await action(doc, formulas ? await loadMathFont() : undefined);
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  }

  const makeBook = () => work(async (doc, font) => {
    const old = about.bookId && await getEbook(about.bookId).catch(() => null);
    const make = async () => {
      let book;
      try {
        book = await uploadEbook(new File([makeEpub(file, doc, math, font)], `${fileName(file.title)}.epub`), { title: file.title, author: file.author });
      } catch (err) {
        if (err.status === 409 && old) return navigate(`/read/${old.id}`); // nothing has changed since
        throw err;
      }
      now.current = { ...now.current, bookId: book.id };
      dirty.current = true;
      await save();
      if (old && old.id !== book.id) await deleteEbook(old.id);
      navigate(`/read/${book.id}`);
    };
    if (!old) return make();
    confirm({
      title: t('Make the book again?'),
      text: `${t('The new book takes the place of the old one. The old one goes to the trash with its notes.')} ${howLong()}`,
      action: t('Make a book'),
      calm: true,
      onYes: () => work(make),
    });
  });

  const saveAs = (extension, make) => work(async (doc, font) => {
    if (await saveFile(`${fileName(file.title)}.${extension}`, make(file, doc, math, font)) !== false) toast(t('Saved'));
  });

  function remove() {
    gone.current = true;
    clearTimeout(timer.current);
    trashNote(id, () => deleteDraft(id), (err) => toast(err.message));
    navigate('/write');
    toast(inTrash(t('In the trash: {title}', { title: file.title || t('Without a title') })), { icon: 'trash', label: t('Undo'), onClick: () => restoreNote(id), onEnd: () => finishTrash(id) });
  }

  const style = useMemo(() => about && styleOf(about.kind, '.sheet-text') + numbersOf(about.kind, '.sheet-text'), [about]);
  if (status !== 'ready') return <section className="draft-page"><Link className="btn btn-flat" to="/write"><Icon name="back" size={16} /> {t('My texts')}</Link><FetchState status={status} what="your texts" error={error} onRetry={load} /></section>;

  return (
    <section className={`draft-page draft-${about.kind}`}>
      <style>{style}</style>
      <header className="write-head" ref={pull}>
        <Link className="btn btn-flat btn-icon" to="/write" data-back aria-label={t('My texts')} title={t('My texts')}><Icon name="back" size={18} /></Link>
        <p className="write-status" role="status">{t('{count} words', { count: words })}{saved === 'failed' ? <b> · {t('Not saved')}</b> : saved === 'saved' && <span> · {t('Saved')}</span>}</p>
        {heads.length > 0 && (
          <Popover quiet icon="list" label={t('Contents')}>
            {(close) => (
              <div className="book-menu write-contents">
                {heads.map(({ pos, level, title: name }) => <button key={pos} type="button" className={`level-${level}`} dir="auto" onClick={() => { close(); goTo(view.current, pos); }}>{name}</button>)}
              </div>
            )}
          </Popover>
        )}
        <Popover quiet icon="more" label={t('More')}>
          {(close) => {
            const act = (action) => () => { close(); action(); };
            return (
              <div className="popover-menu">
                <div className="book-menu">
                  <button type="button" disabled={busy} onClick={act(makeBook)}><Icon name="library" size={18} /><span>{t('Make a book')}<small>{t('It opens in the library')}</small></span></button>
                  <button type="button" disabled={busy} onClick={act(() => saveAs('epub', makeEpub))}><Icon name="download" size={18} /><span>{t('Save as EPUB')}<small>{t('For any reader')}</small></span></button>
                  <button type="button" disabled={busy} onClick={act(() => saveAs('html', makeWebPage))}><Icon name="globe" size={18} /><span>{t('Save as a web page')}<small>{t('For a browser or Word')}</small></span></button>
                </div>
                <div className="write-kinds">
                  <h3>{t('Kind of text')}</h3>
                  <div className="chips">{KINDS.map(({ id: kind, label }) => <button key={kind} type="button" className="chip" aria-pressed={about.kind === kind} onClick={() => change({ kind })}>{t(label)}</button>)}</div>
                </div>
                <div className="book-menu"><button type="button" className="danger" onClick={act(remove)}><Icon name="trash" size={18} /><span>{t('Delete')}</span></button></div>
              </div>
            );
          }}
        </Popover>
      </header>
      <div className="sheet">
        <textarea className="sheet-title" ref={title} rows={1} dir="auto" maxLength={300} value={about.title} placeholder={t('Title')} aria-label={t('Title')} onChange={(e) => change({ title: e.target.value.replace(/\n/g, ' ') })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); view.current.focus(); } }} />
        <input className="sheet-author" dir="auto" maxLength={300} value={about.author} placeholder={t('Author')} aria-label={t('Author')} onChange={(e) => change({ author: e.target.value })} onBlur={(e) => localStorage.setItem(AUTHOR, e.target.value.trim())} />
        <div ref={place} />
      </div>
      {shown && <Tools shown={shown} kind={about.kind} onRun={run} onPut={(name, attrs) => run(put(name, attrs))} onAsk={(what, attrs) => setAsk({ what, attrs, old: Boolean(attrs?.href) })} onPictures={(files) => pictures.current(files)} />}
      {ask && <AskDialog {...ask} onDone={answer} onDelete={() => answer(null)} onClose={() => { setAsk(null); view.current.focus(); }} />}
    </section>
  );
}
