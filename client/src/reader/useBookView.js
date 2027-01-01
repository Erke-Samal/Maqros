// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { speedOf, swiped } from './swipe.js';
import { useEffect, useRef, useState } from 'react';
import { openBookFile } from '#api/bookFile.js';
import { getEbook, saveProgress } from '#api/libraryApi.js';
import { getRecognized } from '#api/recognizerApi.js';
import { message } from '../i18n/index.js';
import { ACTIONS, actionOf } from '../utils/keys.js';
import { openUrl } from '#api/platform.js';
import { isAndroid } from '../utils/device.js';
import { isStill } from '../utils/moves.js';
import { holdLinks } from '../utils/press.js';
import { isAtEnd } from '../utils/reading.js';
import { seriesFromFile } from '../utils/shelves.js';
import { isComic } from '../utils/bookFiles.js';
import { COLORS, SEARCH_COLOR, kindOf } from './colors.js';
import { comicLookOf, loadComicMode, saveComicMode } from './comicMode.js';
import { cutElement, cutPage, pageBox, pictureBox } from './cut.js';
import { contextOf, withoutHyphens } from './context.js';
import { createPageCount } from './pageCount.js';
import { textOf, widerRange, wholeWords } from './select.js';
import { loadEngine } from './engine.js';
import { paintInk } from './ink.js';
import { pictureAt } from './picture.js';
import { hitMark, paintPage, pdfPlace, searchPages } from './pageText.js';
import { cleanLabel, pageSpan, paperPages } from './paperPages.js';
import { applySettings, markCentered } from './settings.js';
import { createTouch, sideOf } from './touch.js';
import { isLive, isPictured, PACES, turnWith } from './turns.js';

const LOADING = { status: 'loading', error: '', ebook: null, toc: [], fixed: false, asText: false, noText: false, pages: 0, paper: null, comic: null };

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

// where a word or a link of a page is in the window
function placeOnScreen(target) {
  const box = target.getBoundingClientRect(); // inside the iframe
  const iframe = (target.startContainer ?? target).ownerDocument.defaultView.frameElement;
  const frame = iframe.getBoundingClientRect(); // the iframe on the page
  const scale = frame.width / iframe.offsetWidth || 1; // djvu pages are made smaller with css
  return { x: frame.left + (box.left + box.width / 2) * scale, y: frame.top + box.top * scale, below: frame.top + box.bottom * scale };
}

// a pen on a phone makes a long press and turns pages too
const isFinger = (e) => e.pointerType === 'touch' || (isAndroid && e.pointerType !== 'mouse');
const pageCfi = (page) => `epubcfi(/6/${(page + 1) * 2})`; // a page of a pdf

// connects <foliate-view> (a web component, not React) with React state
// hostRef = the div where the book goes, startAt = open at this place instead of the last one
// hit = a result of the search in all books: "section.from-to.from-to"
// "fixed" books (pdf, djvu, cbz) are pictures of pages, the others are text that flows
// asText = a pdf as flowing text (public/pdf-text.js). its places are the same pages of the pdf as in the other view
export function useBookView({ ebookId, hostRef, startAt, hit, settings, highlights, ink, active = true, isCopy = false, hideCursor, onOpenNote, onFootnote, onPicture, onKey, onMove, onTap, onMiddle, onPinch, habits, onActive }) {
  const [state, setState] = useState(LOADING);
  const [place, setPlace] = useState(null); // where we are: { cfi, fraction, tocItem, section, range, isLast }
  const [selection, setSelection] = useState(null); // selected text: { quote, position, x, y }
  const [canGoBack, setCanGoBack] = useState(false); // after a link or a search result
  const [before, setBefore] = useState(); // where "Back" leads, the same as place.at
  const [loaded, setLoaded] = useState(0); // 0..1 while the file is coming
  const viewRef = useRef(null);
  const turnRef = useRef(null); // for the buttons of the lower bar and of a phone
  const pagesRef = useRef(new Map()); // pages on the screen now (only fixed): doc -> { index, marks }
  const highlightRef = useRef(); // draws a mark, it comes with the book
  const queryRef = useRef('');
  const hitRef = useRef(null); // { index, places, words } while the found words are on the screen
  const lastCfi = useRef(null);
  const saved = useRef(new Set()); // places that this window has saved, others come from another device

  // "one page / two pages" and "as text" of a pdf are chosen when the book is opened, so then it is opened again
  const opened = useRef({});
  const goal = useRef(null); // the page of a pdf I asked for, it can begin in the middle of the screen
  const foundRef = useRef([]); // results of the search in a pdf as text
  const translation = useRef(''); // the language of the translation that stands on the pages
  const count = useRef(null); // the pages of a text that flows
  const [attempt, setAttempt] = useState(0);
  const paperRef = useRef(null); // the pages of the printed book, see paperPages.js
  const source = useRef(null); // the book as it is in the file, also when it is shown as flowing text

  // events of the book live longer than one render, so they read the newest values from here
  const latest = useRef({});
  latest.current = { settings, highlights, ink, active, isCopy, hideCursor, onOpenNote, onFootnote, onPicture, onKey, onMove, onTap, onMiddle, onPinch, habits, onActive };

  const wordsOn = (index) => [queryRef.current, ...(hitRef.current?.index === index ? hitRef.current.words : [])].filter(Boolean);

  // what the engine draws and opens for a note. in a pdf as text the words are looked for on their page
  function markOf({ position, quote }) {
    const { book } = viewRef.current;
    return book?.quoteHref && quote && pdfPlace(position) ? book.quoteHref(position, quote) : position;
  }

  // the page of the printed book where this text stands
  function paperAt(index, range) {
    const view = viewRef.current;
    const page = view.book.placeOf && range ? view.book.placeOf(range).page : index;
    const own = paperRef.current?.labelOf(page);
    if (own || !paperRef.current || view.book.placeOf) return own || undefined;
    const start = view.isFixedLayout ? null : range.cloneRange();
    start?.collapse(true);
    return cleanLabel(view.getProgressOf(index, start).pageItem?.label) || undefined;
  }

  function hideHit() {
    const { places } = hitRef.current ?? { places: [] };
    hitRef.current = null;
    for (const value of places) viewRef.current?.deleteAnnotation({ value });
    if (viewRef.current?.isFixedLayout) repaint();
  }

  // the pages beside the open ones are loaded too
  const loadedPages = () => [...pagesRef.current].filter(([doc]) => doc.defaultView).map(([doc, { index }]) => ({ doc, index }));
  // the pages of a fixed layout that are on the screen
  const openPages = () => {
    const seen = new Set(viewRef.current?.renderer?.getContents().map(({ doc }) => doc));
    return loadedPages().filter(({ doc }) => seen.has(doc));
  };

  function repaint() {
    for (const [doc, page] of pagesRef.current) {
      if (!doc.defaultView) {
        pagesRef.current.delete(doc); // this page was turned
        continue;
      }
      page.marks = paintPage(doc, latest.current.highlights.filter((n) => pdfPlace(n.position)?.page === page.index), wordsOn(page.index));
    }
  }

  useEffect(() => {
    lastCfi.current = null; // another book
    saved.current = new Set();
  }, [ebookId, startAt, hit]);

  useEffect(() => {
    let cancelled = false;
    let view;
    let pages = { lang: '' }; // the language of the book, and prepare() divides long words
    let timer;
    let unsaved = null;
    let now; // the place that is on the screen, in short
    let lastWheel = 0;
    let tapUsed = false; // this tap has closed or opened something, so it doesn't turn the page
    const loading = new AbortController(); // a closed reader stops the download
    const host = hostRef.current;

    function flush() {
      clearTimeout(timer);
      if (!unsaved) return;
      const { cfi, fraction } = unsaved;
      unsaved = null;
      if (latest.current.isCopy) return;
      saved.current.add(cfi);
      saveProgress(ebookId, cfi, Math.min(1, Math.max(0, fraction))).catch(() => {}); // the next page tries again
    }

    // a phone closes a hidden program without a word
    const flushHidden = () => document.hidden && flush();

    // the place in short: { chapter, page, percent }. the pages of a file say more than its chapters
    function whereIs({ tocItem, page, section, paper, fraction }) {
      const isPaged = view.isFixedLayout || Boolean(view.book.placeOf);
      return {
        chapter: isPaged ? '' : tocItem?.label?.trim(),
        page: paper?.page || (isPaged ? (page ?? section.current) + 1 : ''),
        percent: Math.round((fraction || 0) * 100),
      };
    }

    function handleRelocate({ detail: engineDetail }) {
      let detail = engineDetail;
      const { book } = view;
      if (book.placeOf && detail.range) {
        const at = book.placeOf(detail.range);
        detail = { ...detail, ...at, first: at.page };
        if (goal.current > at.page && goal.current <= at.last) {
          detail.page = goal.current;
          detail.cfi = pageCfi(goal.current);
        }
      }
      if (count.current && !view.isFixedLayout && !book.placeOf && detail.inside) {
        const { size, spacing, letters, words, margins, font, flow, columns, bolder, paragraphs, align, hyphens } = latest.current.settings;
        const look = [size, spacing, letters, words, margins, font, flow, columns, bolder, paragraphs, align, hyphens, host.clientWidth, host.clientHeight, translation.current].join();
        detail = { ...detail, count: count.current.at(look, detail.section.current, detail.inside.part, detail.inside.size) };
      }
      if (paperRef.current) {
        const page = detail.page === undefined ? paperAt(detail.section.current, detail.range) : paperRef.current.labelOf(detail.page);
        detail = { ...detail, paper: { page, shown: pageSpan(page, view.isFixedLayout || book.placeOf ? page : cleanLabel(detail.pageItem?.label)) } };
      }
      const open = view.isFixedLayout && !view.renderer.isStrip ? openPages().map(({ index }) => index) : [];
      detail = { ...detail, at: whereIs(detail), isLast: isAtEnd(detail, open) };
      now = detail.at;
      setPlace(detail);
      // the text that moves under a finger stays selected
      const chosen = isScrolled() && view.renderer.getContents().find(({ doc }) => doc && hasSelection(doc));
      if (chosen) readSelection(chosen.doc, chosen.index, chosen.doc.byFinger);
      else setSelection(null);
      lastCfi.current = detail.cfi;
      if (hitRef.current?.shown && !isHitHere(detail)) hideHit(); // the page was turned
      if (!Number.isFinite(detail.fraction)) return; // the page has no size yet
      unsaved = detail;
      clearTimeout(timer);
      timer = setTimeout(flush, 800); // not on every page when you flip quickly
    }

    const isScrolled = () => !view.isFixedLayout && latest.current.settings.flow === 'scrolled';

    function isHitHere({ section, range }) {
      const { index, places } = hitRef.current;
      if (view.isFixedLayout) return Math.abs(section.current - index) < 2; // two pages can be open
      if (section.current !== index || !range) return false;
      return range.intersectsNode(window.foliate.toShown(view.resolveNavigation(places[0]).anchor(range.startContainer.ownerDocument)).startContainer);
    }

    // finds the words of a search result in the book
    async function openHit(book, findMarks) {
      const [index, ...marks] = hit.split('.').map((part) => part.split('-').map(Number));
      const { ranges = [], words = [] } = await findMarks(book, index[0], marks);
      if (!ranges.length && !words.length) return null;
      if (book.quoteHref) {
        const places = words.map((word) => book.quoteHref(`epubcfi(/6/${(index[0] + 1) * 2})`, word));
        return { index: view.resolveNavigation(places[0]).index, words: [], places };
      }
      return { index: index[0], words, places: ranges.map((range) => view.getCFI(index[0], range)) };
    }

    // every chapter (or pdf page) is its own document inside an iframe
    function handleLoad({ detail: { doc, index } }) {
      if (!view.isFixedLayout) {
        pages.prepare(doc);
        markCentered(doc);
        view.book.fillPictures?.(doc).catch(() => {}); // the text can be read without them
        doc.addEventListener('copy', (e) => {
          const text = doc.getSelection().toString();
          const clean = withoutHyphens(text);
          if (clean === text) return;
          e.preventDefault();
          e.clipboardData.setData('text/plain', clean);
        });
        doc.addEventListener('pointerover', (e) => {
          const picture = pictureAt(e.target);
          if (picture) picture.style.cursor = 'zoom-in';
        });
      }
      holdLinks(doc);
      doc.addEventListener('keydown', handleKey);
      doc.addEventListener('wheel', handleWheel, { passive: true });
      doc.addEventListener('pointermove', (e) => latest.current.onMove(e));
      showCursor(doc, !latest.current.hideCursor);
      let finger = false;
      let settled;
      doc.addEventListener('pointerdown', (e) => {
        finger = isFinger(e);
        doc.byFinger = finger;
        latest.current.onActive();
        latest.current.onMove(e); // a finger does not move over the page before it touches it
        tapUsed = hasSelection(doc) || latest.current.onTap();
        setSelection(null);
      });
      doc.addEventListener('click', handleTap);
      touch.listen(doc);
      // wait a moment: on pointerup the old selection can still be there
      doc.addEventListener('pointerup', () => setTimeout(() => readSelection(doc, index, finger)));
      // a long press belongs to the system, no pointerup comes after it. the ends of the selection are moved later too
      doc.addEventListener('selectionchange', () => {
        if (!finger) return;
        clearTimeout(settled);
        settled = setTimeout(() => (hasSelection(doc) ? readSelection(doc, index, true) : setSelection(null)), 200);
      });
      if (!view.isFixedLayout) return;

      const page = { index, marks: [] };
      pagesRef.current.set(doc, page);
      doc.addEventListener('click', (e) => {
        const mark = hitMark(page.marks, e.clientX, e.clientY);
        if (!mark || hasSelection(doc)) return;
        tapUsed = true;
        latest.current.onOpenNote(mark.note, placeOnScreen(mark.range));
      });
      // pdf.js writes the text a bit later than the picture, and again after every zoom
      const layer = doc.querySelector('.textLayer');
      let wait;
      if (layer) {
        new MutationObserver(() => {
          clearTimeout(wait);
          wait = setTimeout(() => {
            view.book.drawWords?.(doc, index);
            repaint();
          }, 60);
        }).observe(layer, { childList: true });
      }
      view.book.drawWords?.(doc, index);
      repaint();
      paintInk(doc, latest.current.ink.filter((stroke) => stroke.page === index));
    }

    function readSelection(doc, index, finger) {
      const selected = doc.getSelection();
      if (!selected?.toString().trim() || !doc.defaultView) return;
      const range = finger ? wholeWords(selected.getRangeAt(0)) : selected.getRangeAt(0);
      const quote = withoutHyphens(textOf(range, selected)).trim();
      setSelection({
        quote: quote.slice(0, 5000),
        // a page of a pdf has no stable text positions, so the page is remembered
        position: view.isFixedLayout ? view.getCFI(index) : view.book.placeOf?.(range).cfi ?? view.getCFI(index, range),
        page: paperAt(index, range),
        original: window.foliate.originalText(range.startContainer) || window.foliate.originalText(range.endContainer), // the words belong to a translation
        ...placeOnScreen(range),
        finger,
        lang: pages.lang,
        ...contextOf(range, doc, view.isFixedLayout),
      });
    }

    // a zoomed page is higher than the screen: first scroll to its end, then turn it
    function scrollPage(direction) {
      const box = view.renderer;
      if (!view.isFixedLayout || box.isStrip) return false;
      const rest = direction > 0 ? box.scrollHeight - box.clientHeight - box.scrollTop : box.scrollTop;
      if (rest < 4) return false;
      box.scrollBy({ top: direction * box.clientHeight * 0.85, behavior: 'smooth' });
      return true;
    }

    // the edge of the page turns it over a wide picture too, but a small one at the edge could not be opened then
    function isAside(picture, page) {
      const box = picture.getBoundingClientRect();
      return Boolean(sideOf({ view: page, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }, host, isUp()));
    }

    // only a finger: with a mouse people click in the text for nothing
    function handleTap(e) {
      const byMouse = !isFinger(e);
      if (e.target.closest?.('a') || (byMouse && (e.button || e.detail > 1))) return;
      const picture = view?.isFixedLayout ? null : pictureAt(e.target);
      // a tap on a link or on a highlight has its own work, it is known only after all listeners
      setTimeout(() => {
        const used = tapUsed;
        tapUsed = false;
        if (used || e.defaultPrevented || !view?.renderer || (e.view?.document && hasSelection(e.view.document))) return;
        const scrolled = view.renderer.isStrip || (!view.isFixedLayout && latest.current.settings.flow === 'scrolled');
        const side = byMouse || scrolled ? 0 : sideOf(e, host, isUp()); // a mouse turns pages with the wheel, a click is always "the middle"
        if (picture && (!side || isAside(picture, e.view))) return latest.current.onPicture(picture);
        if (byMouse) return latest.current.onMiddle(true);
        if (!side) return latest.current.onMiddle();
        turnPage(directionOf(side));
      }, byMouse && !picture ? 250 : 0); // two clicks choose a word
    }

    // the way of the pages is chosen by the reader. up and down is the same in every language
    const isUp = () => latest.current.habits.way === 'up';
    const directionOf = (side) => (view.book.dir === 'rtl' && !isUp() ? -side : side);

    const touch = createTouch({
      getBox: () => view?.renderer,
      isFixed: () => view.isFixedLayout,
      canSwipe: () => view.isFixedLayout && !view.renderer.isStrip,
      isBusy: () => view.renderer.getContents().some(({ doc }) => doc && hasSelection(doc)),
      isUp,
      isLive: () => isLive(latest.current.habits),
      onSwipe: (side) => turn(directionOf(side)),
      onPinch(ratio, point) {
        if (!view.isFixedLayout) return latest.current.onPinch(ratio);
        const box = view.renderer;
        const page = box.getContents()[0]?.doc?.defaultView.frameElement.parentElement;
        // smaller than the screen = the whole page
        const whole = !box.isStrip && page.offsetWidth * ratio <= box.clientWidth && page.offsetHeight * ratio <= box.clientHeight;
        const zoom = whole ? 'fit-page' : Math.round(Math.min(4, Math.max(0.25, currentZoom() * ratio)) * 100) / 100;
        const { scrollLeft, scrollTop } = box;
        box.setAttribute('zoom', zoom);
        box.scrollTo((scrollLeft + point.x) * ratio - point.x, (scrollTop + point.y) * ratio - point.y);
        latest.current.onPinch(ratio, zoom);
      },
    });

    // keepScroll: the arrows leave a zoomed page where it is
    async function turn(direction, keepScroll) {
      if (!view.lastLocation) return; // the first page is not there yet
      const { habits, settings } = latest.current;
      const change = async () => {
        if (direction > 0) await view.next();
        else await view.prev();
        if (!view.renderer || view.renderer.isStrip) return; // it moved by itself
        if (view.isFixedLayout && !keepScroll) view.renderer.scrollTop = direction > 0 ? 0 : view.renderer.scrollHeight;
      };
      const goesDown = view.renderer.isStrip || (!view.isFixedLayout && settings.flow === 'scrolled');
      if (goesDown || !isPictured(habits) || isLastPage(direction)) return change();
      await turnWith({ host, habits, direction, rtl: view.book.dir === 'rtl', change });
    }

    // nothing comes after it, so nothing is turned
    function isLastPage(direction) {
      if (!view.isFixedLayout) return direction > 0 ? view.renderer.atEnd : view.renderer.atStart;
      const { current, total } = view.lastLocation.section ?? {};
      return direction > 0 ? current >= total - 1 : current <= 0;
    }

    // side: -1 = left, 1 = right
    const turnSide = (side) => turn(view.book.dir === 'rtl' ? -side : side, true);
    const turnPage = (direction) => scrollPage(direction) || turn(direction);
    turnRef.current = { side: turnSide, page: turnPage };

    function handleKey(e) {
      if (!view?.renderer || e.defaultPrevented || e.target.closest?.('input, textarea, select, dialog')) return;
      if (e.currentTarget === document && !latest.current.active) return; // two books are open, the key is for the other one
      if (latest.current.onKey(e)) return e.preventDefault();
      const action = actionOf(e);
      if (action === 'prev') return turnSide(-1);
      if (action === 'next') return turnSide(1);
      if (action && !ACTIONS[action].book && e.currentTarget !== document) {
        // a key of the whole program was pressed inside the page of the book, the program does not hear it from there
        e.preventDefault();
        const { key, code, ctrlKey, metaKey, altKey, shiftKey } = e;
        return window.dispatchEvent(new KeyboardEvent('keydown', { key, code, ctrlKey, metaKey, altKey, shiftKey, cancelable: true }));
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (view.renderer.isStrip && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        view.renderer.scrollBy({ top: e.key === 'ArrowDown' ? 90 : -90 });
      } else if (e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey && !e.target.closest?.('button, a'))) {
        e.preventDefault();
        turnPage(1);
      } else if (e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
        e.preventDefault();
        turnPage(-1);
      }
    }

    // the wheel turns pages too, but one "scroll" of a touchpad is many events, so not more often than 350 ms
    function handleWheel(e) {
      if (!view?.renderer || e.ctrlKey || Math.abs(e.deltaY) < 8) return;
      if (view.renderer.isStrip || (!view.isFixedLayout && latest.current.settings.flow === 'scrolled')) return;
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
      const [{ comicLook, openBook, openAsText, addWords, highlight, preparePages, findMarks, isNoteLink, readNote }, file] = await Promise.all([
        engine,
        openBookFile(ebook, { signal: loading.signal, onProgress: (part) => !cancelled && setLoaded(part) }),
      ]);
      if (cancelled) return;
      let book = await openBook(file);
      if (book.getPageText) addWords(book, await getRecognized(ebookId).catch(() => []));
      source.current = book;
      paperRef.current = paperPages(book);
      if (ebook.position) saved.current.add(ebook.position);
      let comic = null;
      if (book.rendition?.layout === 'pre-paginated') {
        // a new book gets its series in the library a bit later, the file knows it already
        const owner = { id: ebook.id, series: ebook.series || seriesFromFile(book.metadata)?.series };
        const mode = loadComicMode(owner);
        const known = isComic(ebook.format);
        const look = known || book.getPicture ? await comicLookOf(ebook.id, () => comicLook(book, known)) : { drawn: false, tall: false };
        if (cancelled) return book.destroy?.();
        const on = known || (mode.on ?? look.drawn);
        const japanese = !known && look.drawn && (/^ja/i.test([book.metadata?.language].flat()[0] ?? '') || /манга|\bmanga\b/i.test(ebook.title));
        const strip = mode.strip ?? (on && look.tall);
        comic = { owner, on, known, dir: (on && mode.dir) || book.dir || (japanese ? 'rtl' : 'ltr'), strip };
        book.dir = strip ? 'ltr' : comic.dir; // a strip goes only down
        // a picture over two pages stands alone
        if (on && book.getPageSize) book.sections.forEach((section, index) => { section.getPictureSize = () => book.getPageSize(index); });
        if (strip) book.rendition.flow = 'scrolled-continuous';
      }
      const { columns, asText } = latest.current.settings;
      const textBook = asText && ebook.format === 'pdf' && !comic?.on ? await openAsText(book, file).catch(() => null) : null;
      const noText = asText && ebook.format === 'pdf' && !textBook;
      book = textBook ?? book;
      if (textBook) comic = null;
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
      // the text of a footnote is shown next to its number. everything else is a normal jump
      view.addEventListener('link', (e) => {
        const { a, href } = e.detail;
        if (view.isFixedLayout || textBook || !isNoteLink(a)) return;
        e.preventDefault();
        const mark = a.textContent.trim();
        const at = placeOnScreen(a);
        readNote(book, href, mark).catch(() => null).then((text) => {
          if (cancelled) return;
          if (text) latest.current.onFootnote({ mark, text, href, lang: pages.lang, ...at });
          else view.goTo(href);
        });
      });
      // a chapter appeared -> draw my highlights on it
      view.addEventListener('create-overlay', () => {
        for (const note of latest.current.highlights) view.addAnnotation({ value: markOf(note), color: note.color, kind: kindOf(note), style: note.style });
        for (const value of [...(hitRef.current?.places ?? []), ...foundRef.current]) view.addAnnotation({ value, color: 'search' });
      });
      highlightRef.current = highlight;
      view.addEventListener('draw-annotation', ({ detail }) => detail.draw(highlight, { color: COLORS[detail.annotation.color] ?? SEARCH_COLOR, kind: detail.annotation.kind, style: detail.annotation.style }));
      view.addEventListener('show-annotation', ({ detail }) => {
        if (hasSelection(detail.range.startContainer.ownerDocument)) return;
        const note = latest.current.highlights.find((n) => markOf(n) === detail.value);
        if (!note) return;
        tapUsed = true;
        latest.current.onOpenNote(note, placeOnScreen(detail.range));
      });
      view.history.getPlace = () => now;
      view.history.addEventListener('index-change', () => {
        setCanGoBack(view.history.canGoBack);
        setBefore(view.history.before);
      });

      await view.open(book);
      if (cancelled) return close();
      if (!view.isFixedLayout && !textBook) count.current = createPageCount(ebookId, book.sections.map(({ linear, size }) => (linear !== 'no' && size > 0 ? size : 0)));
      Object.assign(view.renderer, { swiped, speedOf });
      view.renderer.canMove = () => !isStill() && isLive(latest.current.habits);
      view.renderer.getPace = () => PACES[latest.current.habits.turnPace] ?? 1;
      // null = the text follows the finger, else only the end of the swipe counts
      view.renderer.getSwipe = () => (isLive(latest.current.habits) ? null : { up: isUp(), turn: (way) => turn(directionOf(way)) });
      applySettings(view, latest.current.settings);
      applied.current = latest.current.settings;
      if (hit && !lastCfi.current) hitRef.current = await openHit(book, findMarks).catch(() => null); // the file could change
      if (cancelled) return;
      const found = hitRef.current && (hitRef.current.places[0] ?? view.getCFI(hitRef.current.index));
      if (found && ebook.position) view.history.pushState(ebook.position); // "Back" returns to the page I was reading
      // a link can have a place that is not in this file, then the saved one is opened
      const start = [lastCfi.current, found, startAt, ebook.position]
        .find((position) => position && book.sections[view.resolveNavigation(position)?.index]);
      if (textBook) goal.current = pdfPlace(start ?? '')?.page ?? null;
      try {
        await view.init({ lastLocation: start });
      } catch {
        await view.init({}); // the first page
      }
      if (cancelled) return;
      if (hitRef.current) hitRef.current.shown = true;
      opened.current = { columns, asText };
      setState({ status: 'ready', error: '', ebook, lang: pages.lang || view.language?.canonical || book.wordsLang?.() || '', toc: book.toc ?? [], fixed: view.isFixedLayout, rtl: book.dir === 'rtl', asText: Boolean(textBook), noText, pages: book.pageCount ?? book.sections.length, paper: paperRef.current, comic });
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
      if (!cancelled) setState({ ...LOADING, status: 'error', error: message(err.message) });
    });
    document.addEventListener('keydown', handleKey);
    host.addEventListener('wheel', handleWheel, { passive: true });
    host.addEventListener('click', handleTap);
    touch.listen(host);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flushHidden);

    const pagesNow = pagesRef.current;
    return () => {
      cancelled = true;
      loading.abort();
      flush();
      document.removeEventListener('keydown', handleKey);
      host.removeEventListener('wheel', handleWheel);
      host.removeEventListener('click', handleTap);
      touch.stop(host);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flushHidden);
      viewRef.current = null;
      hitRef.current = null;
      foundRef.current = [];
      goal.current = null;
      count.current = null;
      drawn.current = new Map();
      pagesNow.clear();
      close();
    };
  }, [ebookId, startAt, hit, hostRef, attempt]);

  useEffect(() => {
    if (state.status !== 'ready') return;
    const again = (state.fixed && settings.columns !== opened.current.columns)
      || (state.ebook.format === 'pdf' && settings.asText !== opened.current.asText);
    if (again) setAttempt((n) => n + 1);
    else restyle();
  }, [settings, state.status, state.fixed, state.ebook]);

  useEffect(() => {
    for (const { doc } of viewRef.current?.renderer?.getContents() ?? []) if (doc) showCursor(doc, !hideCursor);
  }, [hideCursor]);

  // new letters or margins: the engine puts the whole chapter together again and shows it half ready.
  // so the text melts away, changes unseen and comes back
  const applied = useRef(null);
  const melting = useRef(null);
  function restyleNow() {
    applied.current = latest.current.settings;
    applySettings(viewRef.current, applied.current);
  }
  function restyle() {
    if (applied.current === latest.current.settings || melting.current || !viewRef.current?.renderer) return; // the running one takes the newest settings
    melt(restyleNow);
  }

  // work() changes the text while nobody sees it
  function melt(work) {
    const view = viewRef.current;
    const host = hostRef.current;
    if (state.fixed || isStill()) return work();
    const frames = (n) => new Promise((resolve) => { const next = () => (n-- > 0 ? requestAnimationFrame(next) : resolve()); next(); });
    melting.current = (async () => {
      host.style.transition = 'opacity 0.09s ease-out';
      host.style.opacity = 0;
      await new Promise((resolve) => setTimeout(resolve, 100));
      do {
        try {
          if (view === viewRef.current && view?.renderer) work();
        } catch (err) { // the page must come back
          console.error(err);
        }
        work = restyleNow;
        await frames(3);
      } while (applied.current !== latest.current.settings && view === viewRef.current);
      host.style.transition = 'opacity 0.2s ease-out';
      host.style.opacity = '';
      melting.current = null;
    })();
  }

  // a highlight was added, deleted or got another color -> redraw. `drawn` remembers what is on the page now
  const drawn = useRef(new Map()); // place -> color, kind and style
  useEffect(() => {
    const view = viewRef.current;
    if (state.status !== 'ready') return;
    if (view.isFixedLayout) return repaint();
    const now = new Map(highlights.map((note) => [markOf(note), `${note.color} ${kindOf(note)} ${note.style ?? ''}`]));
    for (const [value, look] of now) {
      const [color, kind, style] = look.split(' ');
      if (drawn.current.get(value) !== look) view.addAnnotation({ value, color, kind, style });
    }
    for (const value of drawn.current.keys()) if (!now.has(value)) view.deleteAnnotation({ value });
    drawn.current = now;
  }, [highlights, state.status]);

  useEffect(() => {
    if (state.status !== 'ready' || !state.fixed) return;
    for (const { doc, index } of loadedPages()) paintInk(doc, ink.filter((stroke) => stroke.page === index));
  }, [ink, state.status, state.fixed]);

  // is a saved bookmark on the page that is open now?
  function isHere(position) {
    const view = viewRef.current;
    if (!view || !place) return false;
    if (position === place.cfi) return true;
    if (state.fixed || state.asText) {
      const page = pdfPlace(position)?.page;
      const first = place.first ?? place.section.current;
      return page >= first && page <= (place.last ?? first);
    }
    if (!place.range) return false;
    try {
      const target = view.resolveNavigation(position);
      if (target?.index !== place.section.current) return false;
      const range = window.foliate.toShown(target.anchor(place.range.startContainer.ownerDocument));
      return place.range.isPointInRange(range.startContainer, range.startOffset);
    } catch {
      return false; // between two chapters the old page is already gone, the next relocate checks again
    }
  }

  // target = a page number, a link or a place. note = go to its words, not only to the page
  function goTo(target, note) {
    const view = viewRef.current;
    if (!view) return;
    if (!state.asText) return view.goTo(target);
    const place = typeof target === 'number' ? pageCfi(target) : note ? markOf(note) : target;
    goal.current = null;
    Promise.resolve(view.resolveNavigation(place)).then((resolved) => {
      goal.current = resolved?.page ?? null;
      return view.goTo(place);
    });
  }

  // what "Whole page" means in percents right now, so "+" continues from there
  function currentZoom() {
    // the first page can have an empty place beside it
    if (viewRef.current?.renderer.isStrip) return viewRef.current.renderer.zoomNow;
    for (const { doc } of viewRef.current?.renderer.getContents() ?? []) {
      const shown = doc?.defaultView?.frameElement.getBoundingClientRect().width;
      const width = Number.parseFloat(doc?.querySelector('meta[name=viewport]')?.content.match(/width=([\d.]+)/)?.[1]) || doc?.querySelector('img')?.naturalWidth; // a comic has only a picture
      if (shown && width) return shown / width;
    }
    return 1;
  }

  // any piece of such a page can be cut out, not only a picture of the text
  const cutsFreely = () => Boolean(viewRef.current?.isFixedLayout && viewRef.current.book.getPicture);

  function findToCut(rect) {
    const view = viewRef.current;
    if (cutsFreely()) return pageBox(openPages(), rect);
    return pictureBox(view.isFixedLayout ? openPages() : view.renderer.getContents(), rect);
  }

  // a piece of the page as { jpeg, position }, null = there is no picture under the rectangle
  async function cut(rect) {
    const view = viewRef.current;
    if (cutsFreely()) {
      const piece = await cutPage(view.book, openPages(), rect);
      return piece && { jpeg: piece.jpeg, position: view.getCFI(piece.index), page: paperAt(piece.index) };
    }
    const contents = view.isFixedLayout ? openPages() : view.renderer.getContents();
    const piece = await cutElement(contents, rect);
    if (!piece) return null;
    if (view.isFixedLayout) return { jpeg: piece.jpeg, position: view.getCFI(piece.index), page: paperAt(piece.index) };
    const range = piece.element.ownerDocument.createRange();
    range.selectNode(piece.element);
    return { jpeg: piece.jpeg, position: view.book.placeOf?.(range).cfi ?? view.getCFI(piece.index, range), page: paperAt(piece.index, range) };
  }

  // a page of a scan has got its words
  function showWords(index) {
    for (const page of loadedPages()) if (page.index === index) source.current.drawWords(page.doc, index);
    setState((now) => (now.lang ? now : { ...now, lang: source.current.wordsLang() }));
  }

  // opens the book once more, at the same place
  const reopen = () => setAttempt((n) => n + 1);

  // how the pages go, for the whole series
  function changeComic(change) {
    saveComicMode(state.comic.owner, change);
    reopen();
  }

  const isMine = (position) => saved.current.has(position);

  // one press takes the whole sentence, the next one the whole paragraph
  function widen() {
    for (const { doc } of viewRef.current?.renderer?.getContents() ?? []) {
      const selected = doc?.getSelection();
      if (!selected || selected.isCollapsed) continue;
      const wide = widerRange(selected.getRangeAt(0), doc);
      if (!wide) return;
      selected.removeAllRanges();
      selected.addRange(wide);
    }
  }

  // the page with this number, see pageCount.js
  const findPage = (number) => count.current?.find(number) ?? null;

  function goToPage(number) {
    const { index, part } = count.current.find(number);
    if (index >= 0) viewRef.current?.goTo({ index, anchor: part });
  }

  // the text of the page is changed, and the same place of the book stays open
  function changeText(doc, work) {
    const view = viewRef.current;
    if (!view?.renderer || !doc.defaultView) return;
    const now = view.lastLocation;
    const isOpen = now?.range?.startContainer.ownerDocument === doc;
    let cfi = now?.cfi;
    const kept = view.renderer.kept?.cloneRange();
    if (isOpen && kept?.startContainer.ownerDocument === doc) { // otherwise the book goes a page back every time
      kept.collapse(true);
      cfi = view.getCFI(now.section.current, kept);
    }
    work();
    view.redrawAnnotations(doc);
    if (!isOpen || !cfi) return;
    try {
      view.renderer.scrollToAnchor(view.resolveNavigation(cfi).anchor(doc));
    } catch { /* a place that is not found is not worth the page, the book stays where it is */ }
  }

  // pairs = [[paragraph, its translation]], see useTranslation.js. softly = the reader is looking at them
  async function putTranslations(doc, pairs, lang, softly) {
    translation.current = lang;
    await viewRef.current?.renderer?.settled?.();
    const put = () => translation.current === lang && changeText(doc, () => { // it can be closed while the page melts
      for (const [paragraph, text] of pairs) if (!paragraph.shown) paragraph.shown = window.foliate.putTranslation(paragraph, text, lang) ?? { first: paragraph.first, last: paragraph.last };
    });
    if (!softly || melting.current) return put();
    melt(put);
  }

  // the words of the book are back on all pages
  function dropTranslations() {
    translation.current = '';
    for (const { doc } of viewRef.current?.renderer?.getLoaded?.() ?? viewRef.current?.renderer?.getContents() ?? []) {
      if (doc?.querySelector('[data-original]')) changeText(doc, () => window.foliate.dropTranslations(doc));
    }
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
      if (view.book.getPageText) yield* searchPages(view.book, query, state.paper);
      return;
    }
    if (state.asText) {
      for await (const part of searchPages(view.book, query, state.paper)) {
        const items = part.items.map((item) => ({ ...item, target: view.book.quoteHref(item.target, query) }));
        for (const { target } of items) {
          foundRef.current.push(target);
          view.addAnnotation({ value: target, color: 'search' });
        }
        yield { ...part, items };
      }
      return;
    }
    for await (const part of view.search({ query, draw: highlightRef.current, drawOptions: { color: SEARCH_COLOR } })) {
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
    for (const value of foundRef.current) viewRef.current?.deleteAnnotation({ value });
    foundRef.current = [];
  }

  return { ...state, place, selection, clearSelection, putTranslations, dropTranslations, widen, goToPage, findPage, isHere, currentZoom, canGoBack, before, loaded, goTo, cut, cutsFreely, findToCut, openPages, source, showWords, reopen, changeComic, isMine, search, stopSearch, view: viewRef, turnSide: (side) => turnRef.current?.side(side), turnPage: (direction) => turnRef.current?.page(direction) };
}
