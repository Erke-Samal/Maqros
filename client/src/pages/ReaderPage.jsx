import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext.js';
import { createNote, deleteNote, getNotes } from '../api/libraryApi.js';
import Dialog from '../components/Dialog.jsx';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import ReaderPanel from '../reader/ReaderPanel.jsx';
import ReaderSettings from '../reader/ReaderSettings.jsx';
import { loadSettings, saveSettings, PAPERS } from '../reader/settings.js';
import { useBookView } from '../reader/useBookView.js';
import { downloadMarkdown, sendBook } from '../utils/obsidian.js';

// "12 / 1312", type a number and press Enter to go there
function PageBox({ page, pages, onGo }) {
  const [draft, setDraft] = useState(null); // null = not typing
  function go(e) {
    e.preventDefault();
    const number = Number.parseInt(draft, 10);
    if (number >= 1) onGo(Math.min(number, pages) - 1);
    setDraft(null);
    e.target.elements[0].blur();
  }
  return (
    <form className="page-box" onSubmit={go}>
      <input inputMode="numeric" value={draft ?? page} onFocus={(e) => { setDraft(String(page)); e.target.select(); }} onChange={(e) => setDraft(e.target.value)} onBlur={() => setDraft(null)} aria-label="Page number" />
      / {pages}
    </form>
  );
}

export default function ReaderPage() {
  const ebookId = Number(useParams().ebookId);
  const [params] = useSearchParams();
  const { toast } = useApp();
  const hostRef = useRef(null);
  const [notes, setNotes] = useState([]);
  const [settings, setSettings] = useState(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [tab, setTab] = useState(null); // null = the panel is closed
  const [focusedId, setFocusedId] = useState(null);
  const [focus, setFocus] = useState(false); // only the book, no bars
  const [comment, setComment] = useState(null); // { quote, position, text } while the dialog is open

  const highlights = useMemo(() => notes.filter((n) => n.kind === 'highlight'), [notes]);

  // click on a yellow place in the book -> show its comment
  function openNote(note) {
    if (!note) return;
    setTab('notes');
    setFocusedId(note.id);
  }

  const book = useBookView({ ebookId, hostRef, startAt: params.get('at'), settings, highlights, onOpenNote: openNote, onKey: handleKey });
  const { place, selection } = book;

  useEffect(() => {
    getNotes(ebookId).then(setNotes).catch((err) => toast(err.message));
  }, [ebookId, toast]);

  useEffect(() => {
    if (!book.ebook) return;
    document.title = `${book.ebook.title} · Maqros`;
    return () => {
      document.title = 'Maqros';
    };
  }, [book.ebook]);

  const { fixed } = book;
  const page = (place?.section.current ?? 0) + 1;
  const tocLabel = place?.tocItem?.label?.trim();
  const chapter = fixed ? `Page ${page}` : tocLabel;
  const bookmark = place && notes.find((n) => n.kind === 'bookmark' && book.isHere(n.position));

  const putNote = (saved) =>
    setNotes((prev) => (prev.some((n) => n.id === saved.id) ? prev.map((n) => (n.id === saved.id ? saved : n)) : [saved, ...prev]));
  const dropNote = (id) => setNotes((prev) => prev.filter((n) => n.id !== id));

  async function toggleBookmark() {
    try {
      if (bookmark) {
        await deleteNote(bookmark.id);
        dropNote(bookmark.id);
      } else {
        putNote(await createNote({ kind: 'bookmark', ebookId, position: place.cfi, chapter }));
        toast('Bookmark added');
      }
    } catch (err) {
      toast(err.message);
    }
  }

  async function addHighlight({ quote, position, text }) {
    try {
      putNote(await createNote({ kind: 'highlight', ebookId, position, chapter, quote, text }));
      setComment(null);
      toast(text ? 'Comment saved' : 'Highlighted');
    } catch (err) {
      toast(err.message); // the dialog stays open, the text is not lost
    }
  }

  // letters, zoom and Ctrl+F. true = this key is mine, the browser must not use it
  function handleKey(e) {
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === 'f') setTab('search');
      else if (key === '=' || key === '+') zoom(1);
      else if (key === '-') zoom(-1);
      else return false;
      return true;
    }
    if (e.altKey) return false;
    if (key === '+' || key === '=') zoom(1);
    else if (key === '-') zoom(-1);
    else if (e.code === 'KeyF') toggleFocus(); // code and not key: works with the Russian layout too
    else if (e.code === 'KeyB' && place) toggleBookmark();
    else if (e.key === 'Escape') {
      if (focus) leaveFocus();
      setTab(null);
      setShowSettings(false);
    } else return false;
    return true;
  }

  // everything except the page disappears. without full screen permission it still works inside the window
  function toggleFocus() {
    if (focus) return leaveFocus();
    setFocus(true);
    setTab(null);
    setShowSettings(false);
    document.documentElement.requestFullscreen?.().catch(() => {});
  }

  function leaveFocus() {
    setFocus(false);
    if (document.fullscreenElement) document.exitFullscreen();
  }

  // Esc in full screen is taken by the browser, the page only learns that full screen ended
  useEffect(() => {
    const onChange = () => !document.fullscreenElement && setFocus(false);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen();
    };
  }, []);

  // pictures of pages are zoomed, normal text gets bigger letters
  function zoom(direction) {
    if (fixed) {
      const now = typeof settings.zoom === 'number' ? settings.zoom : book.currentZoom();
      changeSettings({ ...settings, zoom: Math.min(4, Math.max(0.25, Math.round((now + direction * 0.15) * 20) / 20)) });
    } else {
      changeSettings({ ...settings, size: Math.min(200, Math.max(70, settings.size + direction * 10)) });
    }
  }

  function changeSettings(next) {
    setSettings(next);
    saveSettings(next);
  }

  async function allToObsidian() {
    try {
      await sendBook(book.ebook, notes);
      toast('Opening Obsidian…');
    } catch {
      toast('Could not open Obsidian, try ".md"');
    }
  }

  function goTo(target) {
    book.view.current?.goTo(target);
    if (window.innerWidth < 800) setTab(null); // on a phone the panel covers the book
  }

  const paper = PAPERS[settings.paper];
  const minutes = Math.round(place?.time?.section ?? 0);
  const percent = Math.round((place?.fraction ?? 0) * 100);

  return (
    <div className={`reader${focus ? ' reader-focus' : ''} paper-${settings.paper}${fixed ? ' reader-fixed' : ''}${fixed && book.ebook?.format !== 'cbz' ? ' reader-print' : ''}`} data-mode={settings.paper === 'dark' ? 'dark' : 'light'} style={{ '--paper': paper.bg, '--ink': paper.fg }}>
      {focus && (
        <button type="button" className="focus-exit" onClick={leaveFocus}>
          <span><Icon name="close" size={14} /> Show the menu (Esc)</span>
        </button>
      )}
      <header className="reader-bar">
        <Link to="/library" className="btn btn-flat btn-icon" aria-label="Back to my library"><Icon name="back" /></Link>
        {book.canGoBack && (
          <button type="button" className="btn btn-flat btn-small" onClick={() => book.view.current?.history.back()} title="Back to the place before the jump">
            <Icon name="undo" size={16} /> Return
          </button>
        )}
        <div className="reader-title">
          <strong>{book.ebook?.title}</strong>
          <span>{fixed && tocLabel ? tocLabel : chapter}</span>
        </div>
        <button
          type="button"
          className={`btn btn-flat btn-icon${bookmark ? ' on' : ''}`}
          disabled={!place}
          onClick={toggleBookmark}
          aria-pressed={Boolean(bookmark)}
          aria-label="Bookmark this page"
          title="Bookmark this page"
        >
          <Icon name="bookmark" filled={Boolean(bookmark)} />
        </button>
        <button type="button" className="btn btn-flat btn-icon" aria-label="Find in the book" title="Find in the book (Ctrl F)" onClick={() => setTab(tab === 'search' ? null : 'search')}>
          <Icon name="search" />
        </button>
        <button type="button" className="btn btn-flat btn-icon" aria-label="Only the book" title="Only the book (F)" onClick={toggleFocus}>
          <Icon name="expand" />
        </button>
        <button type="button" className="btn btn-flat btn-icon" aria-expanded={showSettings} aria-label="Text and page settings" title="Text and page settings" onClick={() => setShowSettings(!showSettings)}>
          Aa
        </button>
        <button type="button" className="btn btn-flat btn-icon" aria-expanded={tab !== null} aria-label="Contents and notes" title="Contents and notes" onClick={() => setTab(tab ? null : 'contents')}>
          <Icon name="list" />
        </button>
        {showSettings && <ReaderSettings settings={settings} onChange={changeSettings} onZoom={zoom} fixed={fixed} />}
      </header>

      <div className="reader-body">
        <div className="reader-stage" onPointerDown={() => setShowSettings(false)}>
          {book.status !== 'ready' && (
            <>
              <FetchState status={book.status} error={book.error} what="the book" />
              {book.status === 'loading' && <div className="progress load-progress"><span style={{ width: `${book.loaded * 100}%` }} /></div>}
            </>
          )}
          <div ref={hostRef} className="reader-host" />
        </div>
        {tab && (
          <ReaderPanel
            tab={tab}
            ready={book.status === 'ready'}
            search={book.search}
            stopSearch={book.stopSearch}
            onTab={setTab}
            onClose={() => setTab(null)}
            toc={book.toc}
            current={place?.tocItem?.href}
            notes={notes}
            focusedId={focusedId}
            onGo={goTo}
            onSaved={putNote}
            onDeleted={dropNote}
            ebookId={ebookId}
            onObsidian={allToObsidian}
            onDownload={() => downloadMarkdown(book.ebook, notes)}
          />
        )}
      </div>

      <footer className="reader-bar">
        <button type="button" className="btn btn-flat btn-icon" onClick={() => book.view.current?.goLeft()} aria-label="Previous page"><Icon name="back" /></button>
        <input
          type="range"
          min="0"
          max="1"
          step="any"
          value={place?.fraction ?? 0}
          disabled={!place}
          onChange={(e) => book.view.current?.goToFraction(Number(e.target.value))}
          aria-label="Place in the book"
        />
        {fixed ? <PageBox page={page} pages={book.pages} onGo={goTo} /> : <output>{percent}%{minutes > 0 && <span className="only-wide"> · {minutes} min left in chapter</span>}</output>}
        <button type="button" className="btn btn-flat btn-icon" onClick={() => book.view.current?.goRight()} aria-label="Next page"><Icon name="next" /></button>
      </footer>

      {selection && (
        <div
          className="selection-menu"
          style={{ left: Math.min(Math.max(selection.x, 130), window.innerWidth - 130), top: Math.max(selection.y - 52, 60) }}
        >
          <button type="button" onClick={() => { addHighlight(selection); book.clearSelection(); }}>Highlight</button>
          <button type="button" onClick={() => { setComment({ ...selection, text: '' }); book.clearSelection(); }}>Comment</button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(selection.quote).then(() => toast('Copied'), () => toast('Could not copy'));
              book.clearSelection();
            }}
          >
            Copy
          </button>
        </div>
      )}

      {comment && (
        <Dialog title="Comment" onClose={() => setComment(null)}>
          <form onSubmit={(e) => { e.preventDefault(); addHighlight(comment); }}>
            <blockquote>{comment.quote.length > 300 ? `${comment.quote.slice(0, 300)}…` : comment.quote}</blockquote>
            <textarea autoFocus rows="4" maxLength={5000} value={comment.text} onChange={(e) => setComment({ ...comment, text: e.target.value })} aria-label="Your comment" placeholder="Your comment" />
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setComment(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
