// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { inTrash } from '../utils/trash.js';
import BesideDialog from '../components/BesideDialog.jsx';
import { useApp } from '../context/AppContext.js';
import { readerTheme } from '../themes.js';
import { actionOf, withKey } from '../utils/keys.js';
import { lastLibrary } from '../utils/goBack.js';
import { bookIsReady } from '../utils/openBook.js';
import { askNote, canDraw, createNote, createPicture, deleteNote, getNotes, hasCards, hasTrash, parseId, setNoteColor, setNoteStyle } from '#api/libraryApi.js';
import { canTranslateChapters } from '#api/translatorApi.js';
import { copyPicture, copyText, fullScreen, isApp, openInAnki, ownMenu, ownsMenu, paintBars, quit, saveFile, setLight, sharePicture, turnScreen } from '#api/platform.js';
import Dialog from '../components/Dialog.jsx';
import ExportDialog from '../components/ExportDialog.jsx';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import { message, t } from '../i18n/index.js';
import { loadLook, pageLookOf } from '../theme.js';
import { barsAfter } from '../reader/edgeBars.js';
import ColorDots from '../reader/ColorDots.jsx';
import CutLayer from '../reader/CutLayer.jsx';
import Footnote from '../reader/Footnote.jsx';
import Lookup from '../reader/Lookup.jsx';
import PenLayer from '../reader/PenLayer.jsx';
import PictureView from '../reader/PictureView.jsx';
import PlaceLine from '../reader/PlaceLine.jsx';
import TranslationBar from '../reader/TranslationBar.jsx';
import ReaderPanel from '../reader/ReaderPanel.jsx';
import ReaderMore from '../reader/ReaderMore.jsx';
import ReaderSettings from '../reader/ReaderSettings.jsx';
import { colorOf, lastColor, lastStyle, rememberColor } from '../reader/colors.js';
import NotePeek from '../reader/NotePeek.jsx';
import Ribbon from '../reader/Ribbon.jsx';
import Ruler from '../reader/Ruler.jsx';
import SelectionMenu from '../reader/SelectionMenu.jsx';
import { loadSettings, OWN_FONT, paperOf, saveSettings } from '../reader/settings.js';
import { PACE, useAutoRead } from '../reader/useAutoRead.js';
import { VOICE, useReadAloud } from '../reader/useReadAloud.js';
import { canSpeak } from '../reader/speech.js';
import { useFontCss } from '../utils/fonts.js';
import { useBookView } from '../reader/useBookView.js';
import { useFinished } from '../reader/useFinished.js';
import { useFurther } from '../reader/useFurther.js';
import { useFonts } from '../reader/useFonts.js';
import { toCanvas } from '../reader/cut.js';
import { useInk } from '../reader/useInk.js';
import { useIdle } from '../reader/useIdle.js';
import { loadHabits, saveHabits, windowLight } from '../reader/habits.js';
import { useAutoPaper } from '../reader/useAutoPaper.js';
import SleepTimer from '../reader/SleepTimer.jsx';
import AwakeNote from '../reader/AwakeNote.jsx';
import { useAwake } from '../reader/useAwake.js';
import { useBreak } from '../reader/useBreak.js';
import { usePlayer } from '../reader/usePlayer.js';
import { useReadingTime } from '../reader/useReadingTime.js';
import { useRecognizer } from '../reader/useRecognizer.js';
import { useVolumeKeys } from '../reader/useVolumeKeys.js';
import { isAndroid } from '../utils/device.js';
import { finishAllTrash, finishTrash, onRestored, restoreNote, trashNote, withoutTrash } from '../utils/noteTrash.js';
import { savePlace } from '../utils/lastPlace.js';
import { backName } from '../utils/reference.js';
import { safeName } from '../utils/obsidian.js';
import useBack from '../utils/useBack.js';
import usePullDown from '../utils/usePullDown.js';
import { usePhone, useSheet } from '../utils/useWide.js';
import './reader.css';
import '../reader/turns.css';

// "12 / 1312", type a number and press Enter to go there. paper = the page of the printed book: "xii (24 / 1312)"
function PageBox({ page, pages, paper, digits, onGo }) {
  const [draft, setDraft] = useState(null); // null = not typing
  const now = paper ?? String(page);
  const name = paper === undefined ? t('Page number') : t('Page of the printed book');
  function go(e) {
    e.preventDefault();
    if (draft !== null && draft !== now) onGo(draft);
    setDraft(null);
    e.target.elements[0].blur();
  }
  return (
    <form className={`page-box${paper === undefined ? '' : ' page-paper'}`} onSubmit={go}>
      <input inputMode={digits ? 'numeric' : 'text'} value={draft ?? now} placeholder="–" onFocus={(e) => { setDraft(now); e.target.select(); }} onChange={(e) => setDraft(e.target.value)} onBlur={() => setDraft(null)} aria-label={name} title={name} />
      {paper === undefined ? `/ ${pages}` : Boolean(page) && `(${page} / ${pages})`}
    </form>
  );
}

const NOWHERE = new URLSearchParams();
const REST = 4000; // ms without a touch, then the buttons go away
const MOST_TICKS = 120; // more chapters would make one gray line

// one book, or two of them side by side. only one is active: it takes the keys and the reading time
export default function ReaderPage() {
  const ebookId = parseId(useParams().ebookId);
  const [params] = useSearchParams();
  const [second, setSecond] = useState(null); // the id of the other book, the same one is possible too
  const [active, setActive] = useState('first');
  const [focus, setFocus] = useState(false); // only the book, no bars
  const [habits, setHabits] = useState(loadHabits);
  const [news, setNews] = useState(null); // { from, ebookId }: a note was changed on that side
  const shared = { focus, setFocus, habits, setHabits, news, two: Boolean(second), onNews: setNews, onActive: setActive };

  // the shelf is as bright as the rest of the phone
  const light = windowLight(habits);
  useEffect(() => {
    setLight(light);
  }, [light]);
  useEffect(() => () => setLight(-1), []);

  // Esc in full screen is taken by the browser, the page only learns that full screen ended
  useEffect(() => {
    const onChange = () => !document.fullscreenElement && setFocus(false);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen();
    };
  }, []);

  function open(id) {
    setSecond(id);
    setActive('second');
  }
  function close() {
    setSecond(null);
    setActive('first');
  }

  return (
    <div className={second ? 'readers' : undefined}>
      <Reader {...shared} side="first" active={active === 'first'} ebookId={ebookId} params={params} onBeside={open} />
      {second && <Reader key={second} {...shared} side="second" active={active === 'second'} ebookId={second} params={NOWHERE} isCopy={second === ebookId} onBeside={open} onClose={close} />}
    </div>
  );
}

// isCopy = the same book is open on the other side, and the place of that one is remembered
const JUMPED = 10000; // ms

function Reader({ side, active, two, onActive, ebookId, params, isCopy = false, onBeside, onClose, news, onNews, focus, setFocus, habits, setHabits }) {
  const { toast, hideToast, theme, look: appLook } = useApp();
  const phone = usePhone();
  const sheet = useSheet();
  const pull = usePullDown();
  // two books have little room, there the bars simply stand
  const layout = two ? 'plain' : pageLookOf(appLook, phone);
  const isDesk = layout === 'desk' && !phone;
  const stands = layout === 'plain' || layout === 'desk'; // the bars are always there
  const [bars, setBars] = useState(true); // 'edge' = the mouse called them, they go away with it
  const readerRef = useRef(null);
  const [choosing, setChoosing] = useState(false); // the book for the other side
  const hostRef = useRef(null);
  const [notes, setNotes] = useState([]);
  const [settings, setSettings] = useState(() => loadSettings(ebookId));
  const [eink] = useState(() => loadLook().eink);
  const autoPaper = useAutoPaper(settings.paper, habits);
  const paperName = eink ? 'eink' : autoPaper;
  const { fonts, addFonts, deleteFont } = useFonts();
  const [isKazakh, setIsKazakh] = useState(false);
  // nobody knows if the serif font of this computer has the Kazakh letters, Literata has them
  const freeFont = useFontCss(settings.font === 'serif' && isKazakh ? 'literata' : settings.font, OWN_FONT);
  const fontCss = settings.font.startsWith('own:') ? fonts.get(settings.font.slice(4)) : freeFont;
  const look = useMemo(() => ({ ...settings, paper: paperName, theme: paperName === 'theme' ? theme : undefined, fontCss }), [settings, paperName, theme, fontCss]); // "auto" is already a real paper here
  const isGlass = !eink && (theme.buttons ?? 'glass') === 'glass'; // the buttons over a page are glass, if the reader did not choose others
  const [small, setSmall] = useState(null); // the open window of the bar: 'look' or 'more'
  const [tab, setTab] = useState(isDesk ? 'contents' : null); // null = the panel is closed
  const [focusedId, setFocusedId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [lookup, setLookup] = useState(null); // selected text that is being translated
  const [footnote, setFootnote] = useState(null); // { mark, text, href, x, y, below }
  const [peek, setPeek] = useState(null); // { id, x, y, below } a pressed highlight
  const [picture, setPicture] = useState(null); // a picture of the book on the whole window: its element on the page
  const [comment, setComment] = useState(null); // { quote, position, text, color, card } while the dialog is open, card = the text is a question, picture = { jpeg, url } instead of the quote
  const [cutting, setCutting] = useState(false); // the reader draws a rectangle on the page
  const [drawing, setDrawing] = useState(false); // the pen is in the hand
  const [translating, setTranslating] = useState(false); // the page is shown in another language
  const [auto, setAuto] = useState(false); // the book moves by itself
  const barsShown = stands || Boolean(bars || small);
  const quiet = focus || !barsShown || layout === 'floating'; // nothing under the text
  const rulerRef = useRef(null);

  const highlights = useMemo(() => notes.filter((n) => n.kind === 'highlight' && !n.hasPicture), [notes]);

  const [idle, onIdleMove] = useIdle(focus);
  useEffect(() => { // without permission it still works inside the window
    if (!focus) return;
    Promise.resolve(fullScreen(true)).catch(() => {});
    return () => { Promise.resolve(fullScreen(false)).catch(() => {}); };
  }, [focus]);

  // the pages are iframes, a pointer over them has its own coordinates
  function moveRuler(e) {
    const ruler = rulerRef.current;
    if (!ruler || e.pointerType === 'touch') return; // a finger turns pages, it moves the ruler by its handle
    const frame = e.view?.frameElement;
    const box = frame?.getBoundingClientRect();
    const y = box ? box.top + (e.clientY * box.height) / frame.offsetHeight : e.clientY;
    ruler.style.setProperty('--y', `${y - ruler.getBoundingClientRect().top}px`);
  }

  function onMove(e) {
    onIdleMove(e);
    moveRuler(e);
    callBars(e);
  }

  function callBars(e) {
    if (stands || focus || e.pointerType !== 'mouse' || e.buttons) return;
    const box = readerRef.current.getBoundingClientRect();
    const frame = e.view?.frameElement;
    const inside = frame?.getBoundingClientRect();
    const y = (inside ? inside.top + (e.clientY * inside.height) / frame.offsetHeight : e.clientY) - box.top;
    const far = Math.min(y, box.height - y);
    setBars(barsAfter(bars, { far, onPanel: Boolean(e.target.closest?.('.reader-panel')) }));
  }

  function pressMiddle(byMouse) {
    if (!stands && !focus) setBars(!bars);
    else if (!byMouse) toggleFocus();
  }

  const ink = useInk(ebookId, { onError: (err) => toast(message(err.message)), onSaved: () => tell() });

  // click on a colored place in the book -> show its comment
  function openNote(note, at) {
    if (!note) return;
    hideToast(); // the message "Highlighted" would lie over the buttons
    setPeek({ id: note.id, ...at });
  }

  const book = useBookView({ ebookId, hostRef, startAt: params.get('at'), hit: params.get('hit'), settings: look, highlights, ink: ink.strokes, active, isCopy, hideCursor: idle, onOpenNote: openNote, onFootnote: setFootnote, onPicture: setPicture, onKey: handleKey, onTap: closeSmall, onMiddle: pressMiddle, onPinch: pinch, onMove, habits, onActive: () => onActive(side) });
  const { place, selection } = book;
  const recognizer = useRecognizer({
    book, ebookId, isCopy, page: place?.page ?? place?.section.current,
    onReady: () => {
      toast(t('The words of this book are ready'), { icon: 'check' });
      if (settings.asText) book.reopen();
    },
    onError: (err) => toast(message(err.message)),
  });
  const { further, hide: hideFurther } = useFurther(ebookId, isCopy ? null : place, book.isMine);
  const ending = useFinished(book.ebook, isCopy ? null : place, {
    onDone: (on) => toast(on ? t('Read to the end') : t('The mark is removed'), { icon: 'check' }),
    onError: (err) => toast(message(err.message)),
  });
  useEffect(() => { // the page was turned
    setLookup(null);
    setFootnote(null);
  }, [place?.cfi]);
  // in focus mode only a page with an empty lower edge has a place for the words
  const hasRoom = !quiet || (!book.fixed && settings.flow === 'paginated');
  // the next page is only the page. the line and the arrows of the lower bar turn it too, then the bar stays
  const byBar = useRef(0);
  const lastPlace = useRef();
  const [moves, setMoves] = useState(false); // the voice or the time turns the pages, not the reader
  useEffect(() => {
    if (!moves && lastPlace.current && place?.cfi !== lastPlace.current && Date.now() - byBar.current > 1500) setBars(false);
    lastPlace.current = place?.cfi;
  }, [place?.cfi, moves]);
  useEffect(() => { // the first place comes in some steps, they are not turned pages
    if (book.status === 'ready') byBar.current = Date.now();
  }, [book.status]);
  // who only reads sees only the page. a press in the middle calls the buttons back
  useEffect(() => {
    if (stands || bars !== true || small || book.status !== 'ready') return;
    const box = readerRef.current;
    let timer;
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // a finger leaves its hover on the last button, a mouse really stands there
        if (window.matchMedia('(hover: hover)').matches && box.querySelector(':is(.reader-bar > *, .bar-tools > *, .float-menu, .float-look, .auto-bar):hover')) wait();
        else setBars(false);
      }, REST);
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'input'];
    events.forEach((name) => box.addEventListener(name, wait, true));
    wait();
    return () => {
      clearTimeout(timer);
      events.forEach((name) => box.removeEventListener(name, wait, true));
    };
  }, [stands, bars, small, book.status]);
  useEffect(() => {
    if (tab || drawing || cutting || translating) setBars(false);
  }, [tab, drawing, cutting, translating]);
  useEffect(() => {
    if (two) setTab(null); // it would cover the first book
  }, [two]);
  const rest = useBreak(habits.break, hasRoom);
  useReadingTime(ebookId, active && book.status === 'ready', rest.count);

  const loadNotes = useCallback(() => {
    getNotes(ebookId).then((all) => setNotes(withoutTrash(all))).catch((err) => toast(err.message));
  }, [ebookId, toast]);
  useEffect(loadNotes, [loadNotes]);
  useEffect(() => onRestored(loadNotes), [loadNotes]);
  const { load: loadInk } = ink;
  useEffect(() => { // the same book on the other side has a new note
    if (news && news.from !== side && news.ebookId === ebookId) {
      loadNotes();
      loadInk();
    }
  }, [news, side, ebookId, loadNotes, loadInk]);
  const tell = () => two && onNews({ from: side, ebookId });

  useEffect(() => {
    if (!book.ebook || !active) return;
    document.title = `${book.ebook.title} · Maqros`;
    return () => {
      document.title = 'Maqros';
    };
  }, [book.ebook, active]);

  const { fixed, asText } = book;
  const paged = fixed || asText; // the places are pages of the file
  const page = (place?.page ?? place?.section.current ?? 0) + 1;
  const tocLabel = place?.tocItem?.label?.trim();
  const chapter = paged ? t('Page {page}', { page: place?.paper?.page || page }) : tocLabel;
  // where a note stands. paper = its page in the printed book, on two open pages it can be the other one
  const whereIs = (paper) => ({ chapter: paged && paper ? t('Page {page}', { page: paper }) : chapter, page: paper });
  const left = paged ? null : place?.time?.total; // minutes, pages of a file are not counted
  useEffect(() => { // the library shows it
    if (place && !isCopy) savePlace(ebookId, { chapter: tocLabel, minutes: left, progress: place.fraction });
  }, [ebookId, isCopy, place, tocLabel, left]);
  // after a jump the button stays for a while also when the other ones are hidden
  const [jumped, setJumped] = useState(false);
  useEffect(() => {
    if (!book.canGoBack) return;
    setJumped(true);
    const timer = setTimeout(setJumped, JUMPED, false);
    return () => clearTimeout(timer);
  }, [book.canGoBack]);
  const peeked = peek && notes.find((n) => n.id === peek.id);
  const marked = useRef(false);
  const bookmark = place && notes.find((n) => n.kind === 'bookmark' && book.isHere(n.position));

  const putNote = (saved) =>
    setNotes((prev) => (prev.some((n) => n.id === saved.id) ? prev.map((n) => (n.id === saved.id ? saved : n)) : [saved, ...prev]));
  const dropNote = (id) => setNotes((prev) => prev.filter((n) => n.id !== id));

  // the note is on the screen at once and is saved after that. note.saving gives the saved one
  function addAtOnce(data) {
    const saving = createNote({ ebookId, ...data });
    const note = { ...data, id: `new-${crypto.randomUUID()}`, createdAt: new Date().toISOString(), saving };
    putNote(note);
    saving.then(
      (saved) => {
        setNotes((prev) => prev.map((n) => (n.id === note.id ? saved : n)));
        tell();
      },
      (err) => {
        dropNote(note.id);
        toast(err.message);
      },
    );
    return note;
  }

  // what was added by mistake goes away with one press. note = from the page or from the server
  const offerUndo = (text, icon, note) => toast(text, {
    icon,
    label: t('Undo'),
    onClick: async () => {
      dropNote(note.id);
      try {
        const saved = await (note.saving ?? note);
        dropNote(saved.id);
        await deleteNote(saved.id);
        tell();
      } catch (err) {
        loadNotes();
        toast(err.message);
      }
    },
  });

  async function toggleBookmark() {
    if (!bookmark) {
      marked.current = true;
      offerUndo(t('Bookmark added'), 'bookmark', addAtOnce({ kind: 'bookmark', position: place.cfi, ...whereIs(place.paper?.page) }));
      return;
    }
    dropNote(bookmark.id);
    try {
      dropWithUndo(await (bookmark.saving ?? bookmark), t('Bookmark removed'), 'bookmark');
    } catch { /* it was not saved, addAtOnce has said so */ }
  }

  // look = { color } or { style }
  async function restyle(note, look) {
    putNote({ ...note, ...look }); // the page doesn't wait
    try {
      putNote(await (look.color ? setNoteColor(note.id, look.color) : setNoteStyle(note.id, look.style)));
      tell();
    } catch (err) {
      putNote(note);
      toast(err.message);
    }
  }

  function dropWithUndo(note, text = hasTrash ? inTrash(t('The note is in the trash')) : t('Note deleted'), icon = 'trash') {
    trashNote(note.id, () => deleteNote(note.id).then(tell), (err) => toast(err.message));
    dropNote(note.id);
    toast(text, { icon, label: t('Undo'), onClick: () => restoreNote(note.id), onEnd: () => finishTrash(note.id) });
  }

  function highlight(color, style = lastStyle()) {
    const { quote, position, page: paper } = selection;
    rememberColor(color);
    offerUndo(t('Highlighted'), 'marker', addAtOnce({ kind: 'highlight', quote, position, ...whereIs(paper), color, ...(style && { style }) }));
  }

  // a comment waits for the answer: with an error the dialog stays open and the text is not lost
  async function addHighlight({ quote, position, page: paper, text, color, card, picture, anki }) {
    const where = { ebookId, position, ...whereIs(paper) };
    try {
      let note = picture ? await createPicture({ ...where, color }, picture.jpeg) : await createNote({ kind: 'highlight', ...where, quote, text: card ? '' : text, color });
      if (card && text.trim()) note = await askNote(note.id, text);
      putNote(note);
      tell();
      setComment(null);
      if (anki) await openInAnki(note.id);
      else if (card && text.trim()) offerUndo(t('The card comes in the review'), 'review', note);
      else if (picture) offerUndo(t('The picture is in the notes'), 'cut', note);
      else offerUndo(text ? t('Comment saved') : t('Highlighted'), text ? 'comment' : 'marker', note);
    } catch (err) {
      toast(err.message);
    }
  }

  async function cutOut(action, rect) {
    try {
      const piece = await book.cut(rect);
      if (!piece) return toast(t('There is no picture here'));
      if (action !== 'card') {
        const name = `${safeName(book.ebook?.title ?? 'Maqros')}.jpg`;
        if (action === 'copy') await copyPicture(await toCanvas(piece.jpeg));
        else if ((await (action === 'share' ? sharePicture : saveFile)(name, piece.jpeg)) === false) return; // no place was chosen
        if (action !== 'share') toast(action === 'copy' ? t('Copied') : t('The picture is saved'), { icon: 'check' });
        return setCutting(false);
      }
      setCutting(false);
      setComment({ quote: '', position: piece.position, page: piece.page, picture: { jpeg: piece.jpeg, url: URL.createObjectURL(piece.jpeg) }, text: '', color: 'blue', card: true });
    } catch {
      toast(t('This picture could not be taken'));
    }
  }

  const pictureShown = comment?.picture?.url;
  useEffect(() => () => pictureShown && URL.revokeObjectURL(pictureShown), [pictureShown]);

  // it waits while something is open over the page
  const waits = Boolean(selection || lookup || footnote || peek || picture || comment || cutting || drawing || small || (tab && (two || window.innerWidth < 800)));
  useAutoRead({ view: book.view, on: auto && !waits && book.status === 'ready', seconds: habits.pace, jumps: eink, place: place?.cfi, onEnd: () => setAuto(false) });
  const setPace = (step) => changeHabits({ ...habits, pace: Math.min(PACE.most, Math.max(PACE.least, habits.pace + step)) });
  useEffect(() => setIsKazakh(/^kk\b/i.test(book.lang ?? '')), [book.lang]);
  const aloud = useReadAloud({ view: book.view, waits: waits || book.status !== 'ready', rate: habits.voice, lang: book.lang, onError: (err) => toast(message(err.message)) });
  useEffect(() => {
    setMoves(auto || aloud.on);
    if (auto || aloud.on) setBars(true); // its buttons are seen for a moment
  }, [auto, aloud.on]);
  usePlayer({ on: aloud.on, playing: aloud.speaks, book: book.ebook, act: aloud.act, voice: true });
  useEffect(() => {
    ownMenu(active);
    return () => ownMenu(false);
  }, [active]);
  // who falls asleep with the voice does not need the light
  useEffect(() => {
    turnScreen(habits.turn);
  }, [habits.turn]);
  const awake = useAwake(habits.awake && active && book.status === 'ready' && !aloud.sleep && !aloud.asleep, habits.away);
  // who listens needs the sound of these buttons
  useVolumeKeys(habits.volume && active && book.status === 'ready' && !waits && !exporting && !choosing && !aloud.on, book.turnPage);
  const setVoice = (step) => changeHabits({ ...habits, voice: Math.min(VOICE.most, Math.max(VOICE.least, Math.round((habits.voice + step) * 10) / 10)) });

  function toggleAloud() {
    if (aloud.on) return aloud.stop();
    setAuto(false);
    setSmall(null);
    if (translating) { // the voice reads the words of the book, they have to be on the page
      setTranslating(false);
      setTimeout(aloud.start, 300);
    } else aloud.start();
    book.clearSelection();
  }

  // the panel and a window of the bar would lie over each other on a phone
  function showTab(next) {
    setSmall(null);
    setTab(next);
  }

  const mayDraw = canDraw && book.fixed && book.status === 'ready';
  function toggleDrawing() {
    book.clearSelection();
    setCutting(false);
    setSmall(null);
    setDrawing(!drawing);
  }

  function toggleTranslating() {
    aloud.stop();
    setSmall(null);
    setTranslating(!translating);
  }

  function toggleAuto() {
    aloud.stop();
    setSmall(null);
    setAuto(!auto);
  }

  const lines = fixed ? 72 : Math.round(settings.size * 0.16 * settings.spacing * 2.4); // two lines and a bit

  // the keys of a book, see utils/keys.js. true = this key is mine, the browser must not use it
  function handleKey(e) {
    if (e.ctrlKey || e.metaKey) {
      if (isApp && e.code === 'KeyQ') return (finishAllTrash().then(quit), true);
      if (drawing && e.code === 'KeyZ') return (e.shiftKey ? ink.redo() : ink.undo(), true);
    }
    const act = {
      find: () => showTab('search'),
      bigger: () => zoom(1),
      smaller: () => zoom(-1),
      back: book.canGoBack && goBack,
      focus: toggleFocus,
      ruler: () => changeHabits({ ...habits, ruler: !habits.ruler }),
      auto: toggleAuto,
      aloud: canSpeak && book.status === 'ready' && toggleAloud,
      draw: mayDraw && toggleDrawing,
      mark: selection && !selection.original && (() => {
        highlight(lastColor());
        book.clearSelection();
      }),
      bookmark: place && toggleBookmark,
    }[actionOf(e)];
    if (act) {
      act();
      return true;
    }
    if (e.key === 'Escape') {
      if (cutting || drawing) {
        setCutting(false);
        setDrawing(false);
        return true;
      }
      if (lookup || footnote || peek) {
        setLookup(null); // the first Esc closes only the small window
        setFootnote(null);
        setPeek(null);
        return true;
      }
      if (auto) {
        setAuto(false);
        return true;
      }
      if (aloud.on) {
        aloud.stop();
        return true;
      }
      if (focus) leaveFocus();
      else if (!tab && !small) setBars(!bars);
      setTab(null);
      setSmall(null);
    } else return false;
    return true;
  }

  useBack(Boolean(cutting || drawing || lookup || footnote || peek || (tab && !isDesk) || small), () => {
    if (cutting) return setCutting(false);
    if (drawing) return setDrawing(false);
    if (footnote) return setFootnote(null);
    if (lookup) return setLookup(null);
    if (peek) return setPeek(null);
    setTab(null);
    setSmall(null);
  });

  // the cover that opened over the window goes away when the first page is drawn under it
  useEffect(() => {
    if (book.status === 'loading') return;
    const frame = requestAnimationFrame(() => requestAnimationFrame(bookIsReady));
    return () => cancelAnimationFrame(frame);
  }, [book.status]);

  // the panel is gone together with the focus, the book gets it
  const stageRef = useRef(null);
  // the window where the second book was chosen gives the focus back to the first one, the new book takes it
  useEffect(() => {
    if (side === 'second') stageRef.current?.focus({ preventScroll: true });
  }, [side]);
  const isOpen = Boolean(tab || small);
  useEffect(() => {
    if (!isOpen) return;
    return () => {
      if (document.activeElement === document.body) stageRef.current?.focus({ preventScroll: true });
    };
  }, [isOpen]);

  // everything except the page disappears. without full screen permission it still works inside the window
  function toggleFocus() {
    if (focus) return leaveFocus();
    setFocus(true);
    setTab(null);
    setSmall(null);
    // three times are enough to remember it
    const told = Number(localStorage.getItem('told-focus')) || 0;
    if (!isAndroid || told >= 3) return;
    localStorage.setItem('told-focus', told + 1);
    toast(t('Press the middle of the page to return'));
  }

  function toggleCutting() {
    setDrawing(false);
    setSmall(null);
    setCutting(!cutting);
  }

  function leaveFocus() {
    setFocus(false);
  }

  // pictures of pages are zoomed, normal text gets bigger letters
  function zoom(direction) {
    if (fixed) {
      const now = typeof settings.zoom === 'number' ? settings.zoom : book.currentZoom();
      changeSettings({ ...settings, zoom: Math.min(4, Math.max(0.25, Math.round((now + direction * 0.15) * 20) / 20)) });
    } else {
      changeSettings({ ...settings, size: Math.min(200, Math.max(70, settings.size + direction * 10)) });
    }
  }

  // two fingers. zoom is already on the page, here it is only remembered
  function pinch(ratio, zoom) {
    if (zoom) changeSettings({ ...settings, zoom });
    else changeSettings({ ...settings, size: Math.min(200, Math.max(70, Math.round((settings.size * ratio) / 10) * 10)) });
  }

  // a tap on the page first closes what is open over it. true = something was open
  function closeSmall() {
    setLookup(null);
    setFootnote(null);
    setPeek(null);
    setSmall(null);
    return Boolean(lookup || footnote || peek || small);
  }

  function changeSettings(next) {
    setSettings(saveSettings(next, ebookId));
  }

  function changeHabits(next) {
    setHabits(next);
    saveHabits(next);
  }

  const before = backName(book.before, place?.at ?? {});
  const backLabel = before ? t('Back · {place}', { place: before }) : t('Return');
  const goBack = () => {
    setJumped(false);
    book.view.current?.history.back();
  };

  function goTo(target, note) {
    book.goTo(target, note);
    if (two || window.innerWidth < 800) setTab(null); // the panel covers the book
  }

  function goToPage(text) {
    const target = book.paper?.find(text);
    if (target != null) return goTo(target);
    const number = Math.min(Number.parseInt(text, 10), pages);
    if (book.paper || !(number >= 1)) return;
    if (paged) goTo(number - 1);
    else book.goToPage(number);
  }

  const paper = useMemo(() => paperOf(look), [look]);
  useEffect(() => { // a message lies on the page, so it takes its colors and not the ones of the program
    if (!active) return;
    const { style } = document.documentElement;
    const from = getComputedStyle(readerRef.current);
    const names = ['solid', 'text', 'accent', 'accent-text'];
    names.forEach((name) => style.setProperty(`--page-${name}`, from.getPropertyValue(`--${name}`)));
    return () => names.forEach((name) => style.removeProperty(`--page-${name}`));
  }, [active, paper, theme]);
  useEffect(() => {
    if (!active) return;
    const bar = getComputedStyle(readerRef.current).getPropertyValue('--sidebar');
    const gray = fixed && !((paper.kind === 'sepia' || (paperName === 'theme' && paper.kind === 'dark')) && !book.comic?.on); // the same as .reader-stage in the css
    const page = gray ? paper.bg.replace(/[\da-f]{2}/gi, (part) => Math.round(Number.parseInt(part, 16) * 0.878).toString(16).padStart(2, '0')) : paper.bg;
    paintBars(quiet ? page : bar, paper.kind === 'dark');
  }, [active, quiet, paper, paperName, fixed, book.comic]);

  // the small windows of this book close when I go to the other one
  const leave = useRef();
  leave.current = () => {
    if (selection) book.clearSelection();
    setLookup(null);
    setFootnote(null);
    setPeek(null);
    setSmall(null);
  };
  useEffect(() => {
    if (!active) leave.current();
  }, [active]);
  const drawnPages = useMemo(() => [...new Set(ink.strokes.map((stroke) => stroke.page))].sort((a, b) => a - b), [ink.strokes]);
  const minutes = Math.round(place?.time?.section ?? 0);
  const percent = Math.round((place?.fraction ?? 0) * 100);
  // a file has its own pages, the pages of a text are counted
  const number = paged ? page : place?.count?.number;
  const pages = paged ? book.pages : place?.count?.total;
  const ticks = useMemo(() => {
    if (layout !== 'desk' || book.status !== 'ready' || fixed) return [];
    const all = book.view.current?.getSectionFractions?.() ?? [];
    return all.length > MOST_TICKS ? [] : all.filter((part) => part > 0 && part < 1);
  }, [layout, book.status, book.view, fixed]);
  const held = () => { byBar.current = Date.now(); };

  const copyAction = {
    icon: 'copy',
    label: t('Copy'),
    onClick: () => {
      copyText(selection.quote).then(() => toast(t('Copied'), { icon: 'copy' }), () => toast(t('Could not copy')));
      book.clearSelection();
    },
  };

  const isFloating = layout === 'floating';
  const lookBelow = isFloating && sheet; // the thumb does not reach the top of a phone
  const lookButton = (className) => (
    <button type="button" className={className} aria-expanded={small === 'look'} aria-label={t('Text and page settings')} title={t('Text and page settings')} onClick={() => setSmall(small === 'look' ? null : 'look')}>
      Aa
    </button>
  );
  // the place in the book: the lower bar, or a row of the menu
  const line = (
    <>
      <button type="button" className="btn btn-flat btn-icon" onClick={() => book.turnSide(-1)} aria-label={book.rtl ? t('Next page') : t('Previous page')}><Icon name="back" /></button>
      <PlaceLine place={place} chapter={tocLabel} rtl={book.rtl} ticks={ticks} onMove={(part, pull) => { held(); book.view.current?.goToFraction(part, pull); }} />
      {(paged || place?.count || book.paper) && <PageBox page={number} pages={pages} paper={book.paper ? place?.paper?.shown ?? '' : undefined} digits={!book.paper || book.paper.onlyNumbers} onGo={goToPage} />}
      <output>{percent}%{!paged && minutes > 0 && <span className="only-wide"> · {t('{minutes} min left in chapter', { minutes })}</span>}</output>
      <button type="button" className="btn btn-flat btn-icon" onClick={() => book.turnSide(1)} aria-label={book.rtl ? t('Previous page') : t('Next page')}><Icon name="next" /></button>
    </>
  );
  const more = small === 'more' && (
    <ReaderMore
      ebookId={ebookId}
      onReturn={book.canGoBack ? () => { setSmall(null); goBack(); } : undefined}
      before={before}
      onFind={isFloating ? undefined : () => showTab('search')}
      onContents={() => showTab('contents')}
      onNotes={isFloating ? () => showTab('notes') : undefined}
      place={isFloating ? <div className="menu-place">{line}</div> : undefined}
      read={isFloating ? `${percent}%` : undefined}
      onAloud={canSpeak && book.status === 'ready' ? toggleAloud : undefined}
      aloud={aloud.on}
      onTranslate={canTranslateChapters && !fixed ? toggleTranslating : undefined}
      translating={translating}
      onAuto={toggleAuto}
      auto={auto}
      onRuler={() => { changeHabits({ ...habits, ruler: !habits.ruler }); setSmall(null); }}
      ruler={habits.ruler}
      onDraw={mayDraw ? toggleDrawing : undefined}
      drawing={drawing}
      onCut={hasCards && place ? toggleCutting : undefined}
      cutting={cutting}
      onBeside={() => { setChoosing(true); setSmall(null); }}
      onFocus={toggleFocus}
      onFinished={book.ebook ? () => { setSmall(null); ending.change(!ending.finished); } : undefined}
      finished={ending.finished}
    />
  );

  return (
    <div ref={readerRef} onPointerMove={callBars} onPointerDownCapture={() => onActive(side)} onFocusCapture={() => onActive(side)} className={`reader${two && active ? ' reader-active' : ''}${focus ? ' reader-focus' : ''}${idle ? ' reader-idle' : ''} paper-${paper.kind}${paperName === 'theme' ? ' paper-tint' : ''}${rest.due ? ' reader-rest' : ''} reader-${layout}${barsShown ? '' : ' bars-off'}${quiet ? ' reader-quiet' : ''}${isDesk && !fixed && settings.flow === 'paginated' && settings.columns !== 1 ? ' reader-fold' : ''}${fixed ? ' reader-fixed' : ''}${fixed && !book.comic?.on ? ' reader-print' : ''}`} data-mode={paper.kind === 'dark' ? 'dark' : 'light'} data-lit={isGlass || undefined} style={{ ...(!eink && readerTheme(isGlass ? { ...theme, buttons: 'glass' } : theme, paper).vars), '--paper': paper.bg, '--ink': paper.fg }}>
      {focus && (
        <button type="button" className="focus-exit" onClick={leaveFocus}>
          <span><Icon name="close" size={14} /> {isAndroid ? t('Show the menu') : t('Show the menu (Esc)')}</span>
        </button>
      )}
      {focus && <div className="focus-line"><span style={{ width: `${(place?.fraction ?? 0) * 100}%` }} /></div>}
      <header className="reader-bar" ref={two ? undefined : pull}>
        {onClose ? (
          <button type="button" className="btn btn-flat btn-icon" onClick={onClose} aria-label={t('Close this book')} title={t('Close this book')}><Icon name="close" /></button>
        ) : <Link to={params.get('q') ? `/library?q=${encodeURIComponent(params.get('q'))}` : lastLibrary()} data-back className="btn btn-flat btn-icon" aria-label={t('Back')}><Icon name="back" /></Link>}
        {book.canGoBack && !isFloating && (
          <button type="button" className="btn btn-flat btn-small to-before" onClick={goBack} aria-label={backLabel} title={withKey(t('Back to the place before the jump'), 'back')}>
            <Icon name="undo" size={16} /> <span className="only-wide">{backLabel}</span>
          </button>
        )}
        <div className="reader-title">
          <strong>{book.ebook?.title}</strong>
          <span>{paged && tocLabel ? tocLabel : chapter}</span>
        </div>
        <div className="bar-tools">
          <button
            type="button"
            className={`btn btn-flat btn-icon${bookmark ? ' on' : ''}`}
            disabled={!place}
            onClick={toggleBookmark}
            aria-pressed={Boolean(bookmark)}
            aria-label={t('Bookmark this page')}
            title={withKey(t('Bookmark this page'), 'bookmark')}
          >
            <Icon name="bookmark" filled={Boolean(bookmark)} />
          </button>
          <button type="button" className="btn btn-flat btn-icon on-wide-bar" aria-label={t('Find in the book')} title={withKey(t('Find in the book'), 'find')} onClick={() => showTab(tab === 'search' ? null : 'search')}>
            <Icon name="search" />
          </button>
          {!lookBelow && lookButton('btn btn-flat btn-icon')}
          {!isFloating && <>
            <button type="button" className="btn btn-flat btn-icon on-wide-bar" aria-expanded={tab !== null} aria-label={t('Contents and notes')} title={t('Contents and notes')} onClick={() => showTab(tab ? null : 'contents')}>
              <Icon name="list" />
            </button>
            <button type="button" className={`btn btn-flat btn-icon${cutting || drawing ? ' on' : ''}`} aria-expanded={small === 'more'} aria-label={t('More')} title={t('More')} onClick={() => setSmall(small === 'more' ? null : 'more')}>
              <Icon name="more" />
            </button>
          </>}
        </div>
        {small === 'look' && <ReaderSettings settings={settings} onChange={changeSettings} fonts={[...fonts.keys()]} onAddFonts={addFonts} onDeleteFont={deleteFont} onZoom={zoom} fixed={fixed} comic={book.comic} onComic={book.changeComic} isPdf={book.ebook?.format === 'pdf'} noText={book.noText} recognizer={recognizer} habits={habits} onHabits={changeHabits} />}
        {!isFloating && more}
      </header>

      <div className="reader-body">
        <div ref={stageRef} tabIndex={-1} className="reader-stage" onPointerMove={moveRuler} onPointerDown={() => setSmall(null)}>
          {book.status !== 'ready' && (
            <>
              <FetchState status={book.status} error={book.error} what="the book" />
              {book.status === 'loading' && <div className="progress load-progress"><span style={{ width: `${book.loaded * 100}%` }} /></div>}
            </>
          )}
          <div ref={hostRef} className="reader-host" />
          {bookmark && <Ribbon added={marked} />}
          {habits.ruler && <Ruler ref={rulerRef} lines={lines} />}
          {auto && (
            <div className="auto-bar" role="group" aria-label={t('The book moves by itself')}>
              <button type="button" aria-label={t('Less time')} title={t('Less time for one screen, the book goes faster')} onClick={() => setPace(-PACE.step)}>−</button>
              <output title={t('Time for one screen')}>{t('{seconds} s', { seconds: habits.pace })}</output>
              <button type="button" aria-label={t('More time')} title={t('More time for one screen, the book goes slower')} onClick={() => setPace(PACE.step)}>+</button>
              <button type="button" aria-label={t('Stop')} title={withKey(t('Stop'), 'auto')} onClick={() => setAuto(false)}><Icon name="close" size={16} /></button>
            </div>
          )}
          {aloud.on && (
            <div className="auto-bar" role="group" aria-label={t('Reading aloud')}>
              <button type="button" className="only-wide" aria-label={t('The sentence before')} title={t('The sentence before')} onClick={() => aloud.move(-1)}><Icon name="back" size={16} /></button>
              <button type="button" aria-label={aloud.paused ? t('Go on') : t('Pause')} title={aloud.paused ? t('Go on') : t('Pause')} onClick={aloud.pause}><Icon name={aloud.paused ? 'play' : 'pause'} size={16} /></button>
              <button type="button" className="only-wide" aria-label={t('The next sentence')} title={t('The next sentence')} onClick={() => aloud.move(1)}><Icon name="next" size={16} /></button>
              <button type="button" aria-label={t('Slower')} title={t('Slower')} onClick={() => setVoice(-VOICE.step)}>−</button>
              <output title={t('Speed')}>{habits.voice}×</output>
              <button type="button" aria-label={t('Faster')} title={t('Faster')} onClick={() => setVoice(VOICE.step)}>+</button>
              <SleepTimer value={aloud.sleep} chapters={book.toc.length > 0} onChange={aloud.sleepAfter} />
              <button type="button" aria-label={t('Stop')} title={withKey(t('Stop'), 'aloud')} onClick={aloud.stop}><Icon name="close" size={16} /></button>
            </div>
          )}
          {translating && !fixed && book.status === 'ready' && place && <TranslationBar book={book} onClose={() => setTranslating(false)} />}
          {drawing && mayDraw && <PenLayer getPages={book.openPages} getBox={() => book.view.current?.renderer} ink={ink} onTurn={book.turnSide} onClose={toggleDrawing} />}
          {cutting && <CutLayer free={book.cutsFreely()} hint={book.cutsFreely() ? t('Draw a frame around the formula or the picture, or press it') : t('Press a picture')} find={book.findToCut} onTake={cutOut} onMiss={() => toast(t('There is no picture here'))} onCancel={() => setCutting(false)} />}
        </div>
        {tab && (
          <ReaderPanel
            tab={tab}
            ready={book.status === 'ready'}
            search={book.search}
            stopSearch={book.stopSearch}
            recognizer={recognizer}
            onTab={setTab}
            onClose={() => setTab(null)}
            toc={book.toc}
            current={place?.tocItem?.href}
            notes={notes}
            drawn={drawnPages}
            focusedId={focusedId}
            onGo={goTo}
            onSaved={(note) => { putNote(note); tell(); }}
            onDeleted={(id) => { dropNote(id); tell(); }}
            onLinked={() => { loadNotes(); tell(); }}
            ebookId={ebookId}
            onExport={() => setExporting(true)}
          />
        )}
      </div>

      {isFloating ? (
        <>
          {lookBelow && lookButton('float-look')}
          <button type="button" className="float-menu" aria-expanded={small === 'more'} aria-label={t('Menu')} title={t('Menu')} onClick={() => setSmall(small === 'more' ? null : 'more')}>
            <Icon name={small === 'more' ? 'close' : 'list'} />
          </button>
          {book.canGoBack && (
            <button type="button" className={`float-return${jumped ? ' stays' : ''}`} onClick={goBack} title={t('Back to the place before the jump')}><Icon name="undo" size={18} /> <span>{backLabel}</span></button>
          )}
          {more}
        </>
      ) : <footer className="reader-bar" onPointerDownCapture={held} onKeyDownCapture={held}>{line}</footer>}

      {!stands && !barsShown && place && (
        <div className={`page-foot${fixed ? ' page-foot-over' : settings.flow === 'scrolled' ? ' page-foot-over page-foot-strip' : ''}`} aria-hidden="true">{place.paper?.shown ? `${t('page {page}', { page: place.paper.shown })} · ` : number ? `${number} / ${pages} · ` : ''}{percent}%</div>
      )}

      {further && (
        <div className="further" role="status">
          {t('On another device you have read to {percent}%', { percent: Math.round(further.progress * 100) })}
          <button type="button" onClick={() => { hideFurther(); goTo(further.position); }}>{t('Go there')}</button>
          <button type="button" onClick={hideFurther} aria-label={t('Close')} title={t('Close')}><Icon name="close" size={16} /></button>
        </div>
      )}
      {ending.asks && !further && (
        <div className="further" role="status">
          {t('This is the last page')}
          <button type="button" onClick={() => ending.change(true)}>{t('Mark as finished')}</button>
          <button type="button" onClick={ending.refuse} aria-label={t('Close')} title={t('Close')}><Icon name="close" size={16} /></button>
        </div>
      )}

      {rest.due && hasRoom && (
        <button type="button" className="rest-note" title={t('Click to hide')} onClick={rest.hide}>
          {t('You have been reading for {minutes} minutes. Look out of the window for a moment', { minutes: habits.break })}
        </button>
      )}

      {selection && (
        <SelectionMenu
          selection={selection}
          onColor={selection.original ? undefined : (color) => { highlight(color); book.clearSelection(); }}
          actions={selection.original ? [ // notes belong to the words of the book
            { icon: 'library', label: t('Original'), onClick: () => { setFootnote({ ...selection, mark: t('Original'), text: selection.original }); book.clearSelection(); } },
            (ownsMenu || !selection.finger) && copyAction,
          ] : [
            { icon: 'comment', label: t('Comment'), onClick: () => { setComment({ ...selection, text: '', color: 'yellow' }); book.clearSelection(); } },
            isApp && { icon: 'review', label: t('Card'), onClick: () => { setComment({ ...selection, text: '', color: 'blue', card: true }); book.clearSelection(); } },
            { icon: 'translate', label: t('Translate'), onClick: () => { setLookup(selection); book.clearSelection(); } },
            !fixed && { icon: 'widen', label: t('More text'), onClick: book.widen },
            (ownsMenu || !selection.finger) && copyAction, // the menu of the phone has it already
          ]}
        />
      )}

      {peek && peeked && (
        <NotePeek
          key={peek.id}
          note={peeked}
          at={peek}
          onColor={(color) => restyle(peeked, { color })}
          onStyle={(style) => restyle(peeked, { style })}
          onOpen={() => { setPeek(null); setTab('notes'); setFocusedId(peek.id); }}
          onDelete={() => { setPeek(null); dropWithUndo(peeked); }}
          onClose={() => setPeek(null)}
        />
      )}

      <AwakeNote {...awake} />

      {lookup && <Lookup key={`${lookup.quote} ${lookup.x} ${lookup.y}`} what={lookup} ebookId={ebookId} onClose={() => setLookup(null)} />}

      {footnote && <Footnote note={footnote} onClose={() => setFootnote(null)} onGo={footnote.href ? () => { setFootnote(null); goTo(footnote.href); } : undefined} />}

      {picture && <PictureView element={picture} name={book.ebook?.title ?? 'Maqros'} toast={toast} onClose={() => setPicture(null)} />}

      {choosing && <BesideDialog onPick={(id) => { setChoosing(false); onBeside(id); }} onClose={() => setChoosing(false)} />}

      {exporting && <ExportDialog book={book.ebook} notes={notes} onClose={() => setExporting(false)} />}

      {comment && (
        <Dialog title={comment.card ? t('Card') : t('Comment')} onClose={() => setComment(null)}>
          <form onSubmit={(e) => { e.preventDefault(); addHighlight(comment); }}>
            {comment.picture ? <img className="note-picture" src={comment.picture.url} alt={t('Cut out of the page')} style={{ borderColor: colorOf(comment) }} /> : <blockquote style={{ borderColor: colorOf(comment) }}>{comment.quote.length > 300 ? `${comment.quote.slice(0, 300)}…` : comment.quote}</blockquote>}
            <textarea autoFocus rows="4" maxLength={comment.card ? 1000 : 5000} value={comment.text} onChange={(e) => setComment({ ...comment, text: e.target.value })} aria-label={comment.card ? t('Question') : t('Your comment')} placeholder={comment.picture ? t('Question. The picture is the answer') : comment.card ? t('Question. The quote is the answer') : t('Your comment')} />
            <ColorDots label={t('Color')} value={comment.color} onPick={(color) => setComment({ ...comment, color })} />
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setComment(null)}>{t('Cancel')}</button>
              {comment.card && <button type="button" className="btn" onClick={() => addHighlight({ ...comment, anki: true })}>{t('Open in Anki')}</button>}
              <button type="submit" className="btn btn-primary" disabled={comment.card && !comment.picture && !comment.text.trim()}>{t('Save')}</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
