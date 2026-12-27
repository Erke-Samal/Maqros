import { useEffect, useRef, useState } from 'react';
import { openBookFile } from '#api/bookFile.js';
import { getEbook, saveProgress } from '#api/libraryApi.js';
import { openUrl } from '#api/platform.js';
import { COLORS, SEARCH_COLOR } from './colors.js';
import { contextOf, withoutHyphens } from './context.js';
import { loadEngine } from './engine.js';
import { hitMark, paintPage, searchPages } from './pageText.js';
import { applySettings, markCentered } from './settings.js';

const LOADING = { status: 'loading', error: '', ebook: null, toc: [], fixed: false, pages: 0 };

// the end of selecting text is a click too, it must not open a note under the mouse
const hasSelection = (doc) => !(doc.getSelection()?.isCollapsed ?? true);

// the cursor over a page belongs to the document of this page
function showCursor(doc, visible) {
  doc.getElementById('no-cursor')?.remove();
  if (visible) return;
  const style = doc.createElement('style');
  style.id = 'no-cursor';
  style.textContent = '* { cursor: none !important; }';
  doc.documentElement.append(style);
}

// connects <foliate-view> (a web component, not React) with React state
// hostRef = the div where the book goes, startAt = open at this place instead of the last one
// hit = a result of the search in all books: "section.from-to.from-to"
// "fixed" books (pdf, djvu, cbz) are pictures of pages, the others are text that flows
export function useBookView({ ebookId, hostRef, startAt, hit, settings, highlights, hideCursor, onOpenNote, onKey, onMove, onTap }) {
  const [state, setState] = useState(LOADING);
  const [place, setPlace] = useState(null); // where we are: { cfi, fraction, tocItem, section, range }
  const [selection, setSelection] = useState(null); // selected text: { quote, position, x, y }
  const [canGoBack, setCanGoBack] = useState(false); // after a link or a search result
  const [loaded, setLoaded] = useState(0); // 0..1 while the file is coming
  const viewRef = useRef(null);
  const pagesRef = useRef(new Map()); // pages on the screen now (only fixed): doc -> { index, marks }
  const queryRef = useRef('');
  const hitRef = useRef(null); // { index, places, words } while the found words are on the screen
  const lastCfi = useRef(null);

  // "one page / two pages" in a pdf is chosen when the book is opened, so then it is opened again
  const openedColumns = useRef(null);
  const [attempt, setAttempt] = useState(0);

  // events of the book live longer than one render, so they read the newest values from here
  const latest = useRef({});
  latest.current = { settings, highlights, hideCursor, onOpenNote, onKey, onMove, onTap };

  const wordsOn = (index) => [queryRef.current, ...(hitRef.current?.index === index ? hitRef.current.words : [])].filter(Boolean);

  function hideHit() {
    const { places } = hitRef.current ?? { places: [] };
    hitRef.current = null;
    for (const value of places) viewRef.current?.deleteAnnotation({ value });
    if (viewRef.current?.isFixedLayout) repaint();
  }

  function repaint() {
    const view = viewRef.current;
    for (const [doc, page] of pagesRef.current) {
      if (!doc.defaultView) {
        pagesRef.current.delete(doc); // this page was turned
        continue;
      }
      const cfi = view.getCFI(page.index);
      page.marks = paintPage(doc, latest.current.highlights.filter((n) => n.position === cfi), wordsOn(page.index));
    }
  }

  useEffect(() => {
    lastCfi.current = null; // another book
  }, [ebookId, startAt, hit]);

  useEffect(() => {
    let cancelled = false;
    let view;
    let pages = { lang: '' }; // the language of the book, and prepare() divides long words
    let timer;
    let unsaved = null;
    let lastWheel = 0;
    const loading = new AbortController(); // a closed reader stops the download
    const host = hostRef.current;

    function flush() {
      clearTimeout(timer);
      if (!unsaved) return;
      const { cfi, fraction } = unsaved;
      unsaved = null;
      saveProgress(ebookId, cfi, Math.min(1, Math.max(0, fraction))).catch(() => {}); // the next page tries again
    }

    function handleRelocate({ detail }) {
      setPlace(detail);
      setSelection(null);
      lastCfi.current = detail.cfi;
      if (hitRef.current?.shown && !isHitHere(detail)) hideHit(); // the page was turned
      if (!Number.isFinite(detail.fraction)) return; // the page has no size yet
      unsaved = detail;
      clearTimeout(timer);
      timer = setTimeout(flush, 800); // not on every page when you flip quickly
    }

    function isHitHere({ section, range }) {
      const { index, places } = hitRef.current;
      if (view.isFixedLayout) return Math.abs(section.current - index) < 2; // two pages can be open
      if (section.current !== index || !range) return false;
      return range.intersectsNode(view.resolveNavigation(places[0]).anchor(range.startContainer.ownerDocument).startContainer);
    }

    // finds the words of a search result in the book
    async function openHit(book, findMarks) {
      const [index, ...marks] = hit.split('.').map((part) => part.split('-').map(Number));
      const { ranges = [], words = [] } = await findMarks(book, index[0], marks);
      if (!ranges.length && !words.length) return null;
      return { index: index[0], words, places: ranges.map((range) => view.getCFI(index[0], range)) };
    }

    // every chapter (or pdf page) is its own document inside an iframe
    function handleLoad({ detail: { doc, index } }) {
      if (!view.isFixedLayout) {
        pages.prepare(doc);
        markCentered(doc);
        doc.addEventListener('copy', (e) => {
          const text = doc.getSelection().toString();
          const clean = withoutHyphens(text);
          if (clean === text) return;
          e.preventDefault();
          e.clipboardData.setData('text/plain', clean);
        });
      }
      doc.addEventListener('keydown', handleKey);
      doc.addEventListener('wheel', handleWheel, { passive: true });
      doc.addEventListener('pointermove', (e) => latest.current.onMove(e));
      showCursor(doc, !latest.current.hideCursor);
      doc.addEventListener('pointerdown', () => {
        setSelection(null);
        latest.current.onTap();
      });
      // wait a moment: on pointerup the old selection can still be there
      doc.addEventListener('pointerup', () => setTimeout(() => readSelection(doc, index)));
      if (!view.isFixedLayout) return;

      const page = { index, marks: [] };
      pagesRef.current.set(doc, page);
      doc.addEventListener('click', (e) => {
        const note = hitMark(page.marks, e.clientX, e.clientY);
        if (note && !hasSelection(doc)) latest.current.onOpenNote(note);
      });
      // pdf.js writes the text a bit later than the picture, and again after every zoom
      const layer = doc.querySelector('.textLayer');
      let wait;
      if (layer) {
        new MutationObserver(() => {
          clearTimeout(wait);
          wait = setTimeout(repaint, 60);
        }).observe(layer, { childList: true });
      }
      repaint();
    }

    function readSelection(doc, index) {
      const selected = doc.getSelection();
      const quote = withoutHyphens(selected?.toString() ?? '').trim();
      if (!quote || !doc.defaultView) return;
      const range = selected.getRangeAt(0);
      const box = range.getBoundingClientRect(); // inside the iframe
      const iframe = doc.defaultView.frameElement;
      const frame = iframe.getBoundingClientRect(); // the iframe on the page
      const scale = frame.width / iframe.offsetWidth || 1; // djvu pages are made smaller with css
      setSelection({
        quote: quote.slice(0, 5000),
        // a page of a pdf has no stable text positions, so the page is remembered
        position: view.isFixedLayout ? view.getCFI(index) : view.getCFI(index, range),
        x: frame.left + (box.left + box.width / 2) * scale,
        y: frame.top + box.top * scale,
        below: frame.top + box.bottom * scale,
        lang: pages.lang,
        ...contextOf(range, doc, view.isFixedLayout),
      });
    }

    // a zoomed page is higher than the screen: first scroll to its end, then turn it
    function scrollPage(direction) {
      const box = view.renderer;
      if (!view.isFixedLayout) return false;
      const rest = direction > 0 ? box.scrollHeight - box.clientHeight - box.scrollTop : box.scrollTop;
      if (rest < 4) return false;
      box.scrollBy({ top: direction * box.clientHeight * 0.85, behavior: 'smooth' });
      return true;
    }

    async function turn(direction) {
      if (direction > 0) await view.next();
      else await view.prev();
      if (view.isFixedLayout) view.renderer.scrollTop = direction > 0 ? 0 : view.renderer.scrollHeight;
    }

    function handleKey(e) {
      if (!view?.renderer || e.defaultPrevented || e.target.closest?.('input, textarea, select, dialog')) return;
      if (latest.current.onKey(e)) return e.preventDefault();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowLeft') view.goLeft();
      else if (e.key === 'ArrowRight') view.goRight();
      else if (e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey && !e.target.closest?.('button, a'))) {
        e.preventDefault();
        if (!scrollPage(1)) turn(1);
      } else if (e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
        e.preventDefault();
        if (!scrollPage(-1)) turn(-1);
      }
    }

    // the wheel turns pages too, but one "scroll" of a touchpad is many events, so not more often than 350 ms
    function handleWheel(e) {
      if (!view?.renderer || e.ctrlKey || Math.abs(e.deltaY) < 8) return;
      if (!view.isFixedLayout && latest.current.settings.flow === 'scrolled') return;
      const now = Date.now();
      const direction = Math.sign(e.deltaY);
      const box = view.renderer;
      const canScroll = view.isFixedLayout
        && (direction > 0 ? box.scrollHeight - box.clientHeight - box.scrollTop > 4 : box.scrollTop > 4);
      if (canScroll) lastWheel = now; // a normal scroll. don't turn the page at once when it ends
      if (now - lastWheel < 350) return;
      lastWheel = now;
      turn(direction);
    }

    async function open() {
      const engine = loadEngine(); // not after the request but together with it
      engine.catch(() => {}); // the error is shown below, by Promise.all
      const ebook = await getEbook(ebookId);
      const [{ openBook, highlight, preparePages, findMarks }, file] = await Promise.all([
        engine,
        openBookFile(ebook, { signal: loading.signal, onProgress: (part) => !cancelled && setLoaded(part) }),
      ]);
      if (cancelled) return;
      const book = await openBook(file);
      const { columns } = latest.current.settings;
      if (book.rendition?.layout === 'pre-paginated' && columns === 1) book.rendition.spread = 'none';
      if (book.rendition?.layout !== 'pre-paginated') pages = await preparePages(book);
      if (cancelled) return book.destroy?.();

      view = document.createElement('foliate-view');
      viewRef.current = view;
      host.append(view);
      view.addEventListener('relocate', handleRelocate);
      view.addEventListener('load', handleLoad);
      // a link out of the book goes to the browser. a book must not start other programs
      view.addEventListener('external-link', (e) => {
        e.preventDefault();
        if (/^(https?|mailto):/i.test(e.detail.href_)) openUrl(e.detail.href_).catch(() => {});
      });
      // a chapter appeared -> draw my highlights on it
      view.addEventListener('create-overlay', () => {
        for (const note of latest.current.highlights) view.addAnnotation({ value: note.position, color: note.color });
        for (const value of hitRef.current?.places ?? []) view.addAnnotation({ value, color: 'search' });
      });
      view.addEventListener('draw-annotation', ({ detail }) => detail.draw(highlight, { color: COLORS[detail.annotation.color] ?? SEARCH_COLOR }));
      view.addEventListener('show-annotation', ({ detail }) => {
        if (hasSelection(detail.range.startContainer.ownerDocument)) return;
        const note = latest.current.highlights.find((n) => n.position === detail.value);
        if (note) latest.current.onOpenNote(note);
      });
      view.history.addEventListener('index-change', () => setCanGoBack(view.history.canGoBack));

      await view.open(book);
      if (cancelled) return close();
      applySettings(view, latest.current.settings);
      if (hit && !lastCfi.current) hitRef.current = await openHit(book, findMarks).catch(() => null); // the file could change
      if (cancelled) return;
      const found = hitRef.current && (hitRef.current.places[0] ?? view.getCFI(hitRef.current.index));
      if (found && ebook.position) view.history.pushState(ebook.position); // "Back" returns to the page I was reading
      // a link can have a place that is not in this file, then the saved one is opened
      const start = [lastCfi.current, found, startAt, ebook.position]
        .find((position) => position && book.sections[view.resolveNavigation(position)?.index]);
      try {
        await view.init({ lastLocation: start });
      } catch {
        await view.init({}); // the first page
      }
      if (cancelled) return;
      if (hitRef.current) hitRef.current.shown = true;
      openedColumns.current = columns;
      setState({ status: 'ready', error: '', ebook, toc: book.toc ?? [], fixed: view.isFixedLayout, pages: book.sections.length });
      file.downloadRest?.().catch(() => {}); // the pages still come one by one
    }

    function close() {
      try {
        view?.close();
        view?.book?.destroy?.();
      } catch {
        // closed before the first page was drawn
      }
      view?.remove();
    }

    setState(LOADING);
    setLoaded(0);
    setCanGoBack(false);
    open().catch((err) => {
      if (!cancelled) setState({ ...LOADING, status: 'error', error: err.message });
    });
    document.addEventListener('keydown', handleKey);
    host.addEventListener('wheel', handleWheel, { passive: true });
    window.addEventListener('pagehide', flush);

    const openPages = pagesRef.current;
    return () => {
      cancelled = true;
      loading.abort();
      flush();
      document.removeEventListener('keydown', handleKey);
      host.removeEventListener('wheel', handleWheel);
      window.removeEventListener('pagehide', flush);
      viewRef.current = null;
      hitRef.current = null;
      openPages.clear();
      close();
    };
  }, [ebookId, startAt, hit, hostRef, attempt]);

  useEffect(() => {
    if (state.status !== 'ready') return;
    if (state.fixed && settings.columns !== openedColumns.current) setAttempt((n) => n + 1);
    else applySettings(viewRef.current, settings);
  }, [settings, state.status, state.fixed]);

  useEffect(() => {
    for (const { doc } of viewRef.current?.renderer?.getContents() ?? []) if (doc) showCursor(doc, !hideCursor);
  }, [hideCursor]);

  // a highlight was added, deleted or got another color -> redraw. `drawn` remembers what is on the page now
  const drawn = useRef(new Map()); // place -> color
  useEffect(() => {
    const view = viewRef.current;
    if (state.status !== 'ready') return;
    if (view.isFixedLayout) return repaint();
    const now = new Map(highlights.map((note) => [note.position, note.color]));
    for (const [value, color] of now) if (drawn.current.get(value) !== color) view.addAnnotation({ value, color });
    for (const value of drawn.current.keys()) if (!now.has(value)) view.deleteAnnotation({ value });
    drawn.current = now;
  }, [highlights, state.status]);

  // is a saved bookmark on the page that is open now?
  function isHere(position) {
    const view = viewRef.current;
    if (!view || !place) return false;
    if (position === place.cfi) return true;
    if (view.isFixedLayout || !place.range) return false;
    try {
      const target = view.resolveNavigation(position);
      if (target?.index !== place.section.current) return false;
      const range = target.anchor(place.range.startContainer.ownerDocument);
      return place.range.isPointInRange(range.startContainer, range.startOffset);
    } catch {
      return false; // between two chapters the old page is already gone, the next relocate checks again
    }
  }

  // what "Whole page" means in percents right now, so "+" continues from there
  function currentZoom() {
    const doc = viewRef.current?.renderer.getContents()[0]?.doc;
    const width = Number.parseFloat(doc?.querySelector('meta[name=viewport]')?.content.match(/width=([\d.]+)/)?.[1]);
    return width ? doc.defaultView.frameElement.getBoundingClientRect().width / width : 1;
  }

  function clearSelection() {
    viewRef.current?.deselect();
    setSelection(null);
  }

  // gives { progress, label, items: [{ target, excerpt }] } while it goes through the book
  async function* search(query) {
    const view = viewRef.current;
    if (state.status !== 'ready') return; // the book is still opening
    hideHit();
    if (view.isFixedLayout) {
      queryRef.current = query;
      repaint();
      if (view.book.getPageText) yield* searchPages(view.book, query);
      return;
    }
    for await (const part of view.search({ query })) {
      if (part === 'done') return;
      yield {
        progress: part.progress,
        label: part.label,
        items: (part.subitems ?? []).map(({ cfi, excerpt }) => ({ target: cfi, excerpt })),
      };
    }
  }

  function stopSearch() {
    queryRef.current = '';
    if (viewRef.current?.isFixedLayout) repaint();
    else viewRef.current?.clearSearch?.();
  }

  return { ...state, place, selection, clearSelection, isHere, currentZoom, canGoBack, loaded, search, stopSearch, view: viewRef };
}
