// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Routes, Route, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { AppContext } from './context/AppContext.js';
import { getMe, logout, setUnauthorizedHandler } from '#api/authApi.js';
import { hasAudio, openedAudio } from '#api/audioApi.js';
import { hasBackups } from '#api/backupApi.js';
import { isApp, onLink, paintBars, quit, systemColors, turnScreen } from '#api/platform.js';
import { hasCatalogs } from '#api/catalogApi.js';
import { onOpenedBooks } from '#api/folderApi.js';
import { getEbooks } from '#api/libraryApi.js';
import { hasWriting } from '#api/draftApi.js';
import { getNoteReview, getReview, hasReview } from '#api/reviewApi.js';
import { loadTexts, message as translated, setTexts, t } from './i18n/index.js';
import { isAndroid, isComputer } from './utils/device.js';
import { allThemes, applyLook, edgesOf, isDarkMode, isHidden, loadLook, nextTheme, onSystemMode, ownFrom, saveLook, setSystemColors, shelfLookOf, themeOf, withBefore, withHidden, withTheme } from './theme.js';
import { isDarkTheme } from './themes.js';
import { loadHabits, paperNow, turnOutside } from './reader/habits.js';
import FirstSteps from './components/FirstSteps.jsx';
import './listen/listen.css';
import ListenBar from './listen/ListenBar.jsx';
import Listening from './listen/Listening.jsx';
import AwakeNote from './reader/AwakeNote.jsx';
import { useAwake } from './reader/useAwake.js';
import { loadSettings, paperOf } from './reader/settings.js';
import GlassLens from './components/GlassLens.jsx';
import LivingSky from './components/LivingSky.jsx';
import { hasBefore, rememberPage } from './utils/goBack.js';
import Sidebar from './components/Sidebar.jsx';
import Tabs from './components/Tabs.jsx';
import TopBar from './components/TopBar.jsx';
import { forgetKept } from './utils/kept.js';
import Hints from './components/Hints.jsx';
import Icon from './components/Icon.jsx';
import Dialog from './components/Dialog.jsx';
import KeyList from './components/KeyList.jsx';
import TrashDialog from './components/TrashDialog.jsx';
import QuickJump from './components/QuickJump.jsx';
import PageGuard from './components/PageGuard.jsx';
import FetchState from './components/FetchState.jsx';
import BookRoute from './pages/BookRoute.jsx';
import LibraryPage from './pages/LibraryPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import Rescue from './components/Rescue.jsx';
import { keepCopyIfDue, takeRestoredPage } from './utils/backups.js';
import { finishAllTrash } from './utils/noteTrash.js';
import { prepareBook, prepareTabs } from './utils/bookFacts.js';
import { shelvesOf } from './utils/shelves.js';
import { actionOf } from './utils/keys.js';
import { calmly, growCover, isPlainClick, watchMarks } from './utils/moves.js';
import { watchPresses } from './utils/unfold.js';
import { lowerPage } from './utils/lowerPage.js';
import { closeBook, openBook } from './utils/openBook.js';
import { takeOpened } from './utils/openedBooks.js';
import { hasMissed, rememberTouch } from './utils/trueTouch.js';
import { watchTrash } from './utils/trash.js';
import { watchUpdates } from './utils/updates.js';
import { markPage, watchPages } from './utils/under.js';
import useBack from './utils/useBack.js';
import { usePhone } from './utils/useWide.js';

// the library is here at once, the other pages come right after it, so the first screen does not wait for them
const PAGES = {
  Book: () => import('./pages/BookPage.jsx'),
  Catalogs: () => import('./pages/CatalogsPage.jsx'),
  Notes: () => import('./pages/NotesPage.jsx'),
  Settings: () => import('./pages/SettingsPage.jsx'),
  Stats: () => import('./pages/StatsPage.jsx'),
  Review: () => import('./pages/ReviewPage.jsx'),
  Words: () => import('./pages/WordsPage.jsx'),
  Drafts: () => import('./pages/DraftsPage.jsx'),
  Draft: () => import('./pages/DraftPage.jsx'),
  About: () => import('./pages/AboutPage.jsx'),
  Reader: () => import('./pages/ReaderPage.jsx'),
  Listen: () => import('./listen/ListenPage.jsx'),
};
const AddAudio = lazy(() => import('./listen/AddAudio.jsx'));
// lazy() shows "loading" for a moment even when the code is already here, so a page that has come is drawn directly
const [BookPage, CatalogsPage, NotesPage, SettingsPage, StatsPage, ReviewPage, WordsPage, DraftsPage, DraftPage, AboutPage, ReaderPage, ListenPage] = Object.keys(PAGES).map((name) => {
  const load = PAGES[name];
  let come;
  PAGES[name] = () => load().then((module) => { come = module.default; return module; });
  const Later = lazy(PAGES[name]);
  return function Page(props) {
    const [Shown] = useState(() => come ?? Later);
    return <Shown {...props} />;
  };
});

const FIRST_COPY = 60 * 1000;
const NEXT_COPIES = 6 * 60 * 60 * 1000;

const paperOfBook = (id, look) => {
  const settings = loadSettings(id);
  return paperOf({ ...settings, theme: themeOf(look), paper: look.eink ? 'eink' : settings.paper === 'auto' ? paperNow(loadHabits()) : settings.paper }).bg;
};

export default function App({ firstLanguage }) {
  const navigate = useNavigate();
  const location = useLocation();
  // undefined = we don't know yet, null = guest
  const [user, setUser] = useState(undefined);
  const [message, setMessage] = useState(null); // { text, action }
  const [question, setQuestion] = useState(null); // { title, text, action, onYes, onNo, calm }, calm = nothing is deleted
  const [look, setLook] = useState(loadLook);
  const isDark = isDarkMode(look); // "like the system" changes it in the evening
  const [evening, setEvening] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const theme = useMemo(() => themeOf(look), [look, isDark, evening]);
  const [language, setLanguage] = useState(firstLanguage);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shelves, setShelves] = useState([]); // in the sidebar, the pages with the list of books send it
  const [due, setDue] = useState(0); // cards for the review of today
  const [jumping, setJumping] = useState(false); // Ctrl K
  const [keysOpen, setKeysOpen] = useState(false); // the list of the keys
  const [guide, setGuide] = useState(null); // 'setup' or 'lesson', called again by the reader
  useBack(menuOpen, () => setMenuOpen(false));
  const phone = usePhone();
  const showcase = shelfLookOf(look, phone) === 'showcase';
  const sideHidden = !phone && (showcase || isHidden(look, 'side')); // then it comes over the page, like the sheet of a phone
  const menuButton = useRef(null);
  const [recordings, setRecordings] = useState(null); // { found, onAdded }: audiobooks in the window where they are added
  const addingAudio = useRef(false);
  const [inTrash, setInTrash] = useState(false); // the window with what was deleted
  const toastTimer = useRef();
  const toastEnd = useRef();

  const hideToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setMessage((now) => now && { ...now, gone: true }); // the words stay while it goes away
    toastEnd.current?.();
    toastEnd.current = undefined;
  }, []);

  // action = { icon, label, onClick, onEnd }: a button in the message, or only its picture. onEnd = the message is gone, it is too late to press
  const toast = useCallback((text, action) => {
    hideToast();
    setMessage({ text, action });
    toastEnd.current = action?.onEnd;
    toastTimer.current = setTimeout(hideToast, action?.label ? 5000 : Math.min(4500, 1200 + String(text).length * 45)); // as long as it takes to read it
  }, [hideToast]);

  // the page can be closed before the message goes away
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && toastEnd.current && hideToast();
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [hideToast]);

  // the menu of a phone, or the hidden side panel: the keyboard goes into it and comes back to its button
  useEffect(() => {
    if (!menuOpen) return;
    const button = menuButton.current;
    const close = () => setMenuOpen(false);
    const onKey = (e) => e.key === 'Escape' && close();
    const wide = window.matchMedia('(max-width: 800px)');
    [...document.querySelectorAll('.sidebar button, .sidebar a')].find((one) => one.offsetParent)?.focus(); // what the tabs show is hidden there
    window.addEventListener('keydown', onKey);
    wide.addEventListener('change', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', close);
      button?.focus();
    };
  }, [menuOpen]);

  // a new page starts from its top. after Back the place is left to the browser
  const moved = useNavigationType();
  useEffect(() => rememberPage(location), [location]);
  const mainRef = useRef(null);
  useEffect(() => watchPages(mainRef.current), []);
  useEffect(markPage, [location]);
  useEffect(() => {
    if (moved !== 'POP') window.scrollTo(0, 0);
  }, [location.pathname, moved]);

  // is there a login cookie from last time? only the server can tell (HttpOnly). 401 = guest, that's fine
  useEffect(() => {
    getMe().then(setUser).catch(() => setUser(null));
    setUnauthorizedHandler(() => {
      setUser(null);
      toast(t('Your session expired, please log in again'));
    });
  }, [toast]);

  useEffect(() => {
    const timer = setTimeout(() => Object.values(PAGES).forEach((load) => load().catch(() => {})), 1000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(prepareTabs, 2000); // the first screen goes before them
    return () => clearTimeout(timer);
  }, [user]);

  useEffect(() => { // the page of a book is asked for while the finger is still down
    const ask = (e) => {
      const id = e.target.closest?.('a[href^="/book/"]')?.pathname.split('/')[2];
      if (id) prepareBook(id);
    };
    document.addEventListener('pointerdown', ask, { capture: true, passive: true });
    return () => document.removeEventListener('pointerdown', ask, { capture: true });
  }, []);

  useEffect(() => {
    if (!hasBackups) return;
    // the program was closed in the middle of a restore
    takeRestoredPage().then((taken) => taken && window.location.reload()).catch(() => {});
    // not at the start, there is enough to do. a copy that failed is tried again later, and the settings show the last good one
    const keep = () => keepCopyIfDue().catch(() => {});
    const first = setTimeout(keep, FIRST_COPY);
    const next = setInterval(keep, NEXT_COPIES);
    return () => {
      clearTimeout(first);
      clearInterval(next);
    };
  }, []);

  useEffect(() => {
    if (!isApp) return;
    // in an open book the key goes to ReaderPage
    const onKey = (e) => e.ctrlKey && e.code === 'KeyQ' && !e.defaultPrevented && finishAllTrash().then(quit);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => onLink((path) => (path ? navigate(path) : toast(t('This link does not open a book')))), [navigate, toast]);

  // look() finds them, and it can be a window of the system. one choice at a time
  const addRecordings = useCallback(async (look, onAdded) => {
    if (addingAudio.current) return;
    addingAudio.current = true;
    setRecordings({ found: null, onAdded });
    let found = null;
    try {
      found = await look();
      if (found && !found.length) toast(t('There are no MP3, M4A or M4B files here'));
    } catch (err) {
      toast(translated(err.message));
    }
    if (found?.length) return setRecordings({ found, onAdded });
    setRecordings(null);
    addingAudio.current = false;
  }, [toast]);
  const closeRecordings = () => {
    setRecordings(null);
    addingAudio.current = false;
  };
  function recordingsAdded(books) {
    window.dispatchEvent(new Event('maqros-sync')); // the open library shows them
    if (recordings.onAdded) recordings.onAdded(books);
    else toast(t('{count} books added', { count: books.length }), { icon: 'check' });
  }

  useEffect(() => onOpenedBooks((files) => {
    const sounds = files.filter(({ audio }) => audio).map(({ number }) => number);
    const books = files.filter(({ audio }) => !audio);
    if (books.length) takeOpened(books, { toast, navigate });
    if (sounds.length) addRecordings(() => openedAudio(sounds), (added) => navigate(added.length === 1 ? `/read/${added[0].id}` : '/library'));
  }, (err) => toast(translated(err.message))), [addRecordings, navigate, toast]);

  // the reader takes the whole window, a guest has nothing to see in the sidebar
  const reading = location.pathname.startsWith('/read/');
  const plain = !user || reading || location.pathname.startsWith('/write/');
  const awake = useAwake(isAndroid && !reading && loadHabits().awake, loadHabits().away); // an open book has its own rules, see ReaderPage
  useEffect(() => {
    if (!reading) turnScreen(turnOutside(loadHabits()));
  }, [reading]);

  const worn = useRef(null); // the look the bars of the phone are painted for
  const wear = (one) => {
    const ready = applyLook(one);
    if (reading) return;
    const dark = isDarkTheme(themeOf(one));
    paintBars(getComputedStyle(document.documentElement).getPropertyValue('--window'), dark);
    worn.current = one;
    if (isAndroid) ready.then(() => edgesOf(one)).then(([top, foot]) => worn.current === one && paintBars(top, dark, foot));
  };
  useEffect(() => {
    const show = () => wear(look);
    const again = () => {
      show();
      setEvening((n) => n + 1);
    };
    // another wallpaper is chosen while the program waits behind the others
    const ask = () => document.hidden || systemColors().then((colors) => setSystemColors(colors) && again(), () => {});
    show();
    ask();
    document.addEventListener('visibilitychange', ask);
    const stop = onSystemMode(again);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', ask);
    };
  }, [look, reading]);

  const onBooks = useCallback((books) => setShelves(shelvesOf(books)), []);
  const loggedIn = Boolean(user);
  useEffect(() => {
    if (loggedIn && !reading && !location.pathname.startsWith('/library')) getEbooks().then(onBooks, () => {});
    // only for the first page: the library and the page of a book send every change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, onBooks]);
  useEffect(() => {
    if (!hasReview || !loggedIn || reading) return;
    Promise.all([getReview(), getNoteReview()]).then(([words, notes]) => setDue(words.length + notes.length), () => {});
  }, [loggedIn, reading, location.pathname]);

  // the showcase never has the panel beside it, there the button only opens it
  function changeSide() {
    if (phone || showcase) return setMenuOpen(!menuOpen);
    setMenuOpen(false);
    changeLook(withHidden(look, 'side', !sideHidden));
  }

  const actions = {
    palette: () => setJumping(true),
    help: () => setKeysOpen(true),
    settings: () => navigate('/settings'),
    side: () => !reading && changeSide(),
    library: () => navigate('/library'),
    theme: () => {
      const next = nextTheme(look);
      changeLook(next);
      const theme = themeOf(next);
      toast(theme.label ? t(theme.label) : theme.name || t('My theme'));
    },
  };
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    if (!loggedIn) return;
    const onKey = (e) => {
      const act = latest.current[actionOf(e)];
      if (!act || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      // a letter is written into the field, only Ctrl or Alt makes a key of it
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      act();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loggedIn]);
  useEffect(watchMarks, []);
  useEffect(watchPresses, []);
  useEffect(watchUpdates, []);
  const showTrash = useCallback(() => setInTrash(true), []);
  // a book is not disturbed, and a message with "Undo" stays as long as it should
  const isFree = useRef();
  isFree.current = loggedIn && !reading && !inTrash && (!message || message.gone);
  useEffect(() => watchTrash(() => isFree.current && document.visibilityState === 'visible', (text) => toast(text, { icon: 'trash', label: t('Open the trash'), onClick: showTrash })), [toast, showTrash]);

  setTexts(language); // before the pages are drawn
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  async function changeLanguage(code) {
    try {
      await loadTexts(code);
    } catch {
      return toast(t('Could not load the language'));
    }
    localStorage.setItem('language', code);
    setLanguage(code);
  }

  function changeLook(wanted) {
    const next = withBefore(wanted, look);
    saveLook(next);
    // the colors first and the pages after them: both are in the same frame, and nobody sees one theme with the glass of another
    calmly(() => wear(next));
    setLook(next);
  }

  const commands = !jumping ? [] : [
    { id: 'mode', icon: isDark ? 'sun' : 'moon', title: isDark ? t('Make the program light') : t('Make the program dark'), run: () => changeLook({ ...look, mode: isDark ? 'light' : 'dark' }) },
    ...allThemes(look).map((theme) => ({ id: theme.id, name: theme.label ? t(theme.label) : theme.name || t('My theme') }))
      .map(({ id, name }) => ({ id, icon: isDark ? 'moon' : 'sun', title: t('Theme: {name}', { name }), more: look.theme === id ? t('on now') : '', run: () => changeLook(withTheme(look, id)) })),
    { id: 'next-theme', icon: 'next', title: t('Next theme'), key: 'theme', run: actions.theme },
    { id: 'own-theme', icon: 'edit', title: t('Make my own theme from this one'), run: () => { changeLook(ownFrom(look, t('My theme'))); navigate('/settings?tab=look'); } },
    { id: 'motion', icon: 'play', title: look.motion ? t('Switch the animations off') : t('Switch the animations on'), run: () => changeLook({ ...look, motion: !look.motion }) },
    ...(phone || showcase || reading ? [] : [{ id: 'side', icon: 'side', title: sideHidden ? t('Show the side panel') : t('Hide the side panel'), key: 'side', run: changeSide }]),
    ...(reading ? [] : [{ id: 'lesson', icon: 'play', title: t('Watch the lesson again'), run: () => setGuide('lesson') }]),
    ...(isComputer ? [
      { id: 'help', icon: 'info', title: t('All the keys'), key: 'help', run: actions.help },
      { id: 'change-keys', icon: 'gear', title: t('Change the keys'), run: () => navigate('/settings?tab=keys') },
    ] : []),
  ];

  // a link to a book: it opens from its cover. a link from the book to the library: it goes back to its place
  function onLinkClick(e) {
    const link = e.target.closest('a[href]');
    if (link?.matches('.book-link') && hasMissed(link)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!link || !isPlainClick(e) || link.closest('[role="checkbox"]')) return;
    const id = link.pathname.match(/^\/read\/([^/]+)$/)?.[1];
    if (id && !reading) {
      const cover = link.querySelector('.cover') ?? link.closest('.book, .now-book, .book-top')?.querySelector('.cover');
      e.preventDefault();
      const go = () => navigate(link.pathname + link.search + link.hash);
      // its code is loaded while the cover moves. a recording has no paper to open, its cover goes to the player
      if (cover?.querySelector('.cover-audio')) {
        PAGES.Listen();
        growCover(cover, go, '.listen-cover .cover');
      } else {
        PAGES.Reader();
        openBook(cover, paperOfBook(id, look), go);
      }
    } else if (link.hasAttribute('data-back') && !reading) {
      if (!hasBefore()) return;
      e.preventDefault();
      navigate(-1);
    } else if (link.hasAttribute('data-back')) {
      const last = location.pathname.split('/')[2];
      e.preventDefault();
      const go = () => (hasBefore() ? navigate(-1) : navigate(link.pathname + link.search + link.hash));
      const player = document.querySelector('main .listen');
      if (player) return lowerPage(player, go);
      closeBook(() => [...document.querySelectorAll(`a[href="/read/${CSS.escape(last)}"] .cover`)].find((one) => one.getBoundingClientRect().width), paperOfBook(last, look), go);
    }
  }

  function answer(yes) {
    setQuestion(null);
    if (yes) question.onYes();
    else question.onNo?.();
  }

  async function handleLogout() {
    try {
      await finishAllTrash();
      await logout();
      forgetKept();
      setUser(null);
      navigate('/login');
    } catch (err) {
      toast(err.message); // the cookie is still there, so don't pretend
    }
  }

  const shared = useMemo(() => ({ user, toast, hideToast, confirm: setQuestion, onBooks, look, theme, showGuide: setGuide, addRecordings, showTrash }), [showTrash, user, toast, hideToast, onBooks, look, theme, addRecordings]);

  const forLook = { look, onLook: changeLook, language, onLanguage: changeLanguage };

  // pages only for logged in users
  const priv = (page) => {
    if (user === undefined) return <FetchState status="loading" what="your account" />;
    return user ? page : <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  };

  return (
    <AppContext.Provider value={shared}>
      {theme.glass > 0 && !look.eink && <GlassLens />}
      {theme.live && !reading && !look.eink && look.back !== 'picture' && <LivingSky dark={isDark} onSky={() => applyLook(look)} />}
      <div className={`app${menuOpen ? ' menu-open' : ''}${plain ? ' app-plain' : sideHidden ? ' app-free' : ''}${!plain && sideHidden && !showcase ? ' app-with-menu' : ''}`}>
        {!plain && (
          <>
            <Sidebar user={user} shelves={shelves} due={due} showcase={showcase} hidden={sideHidden} onSide={phone || showcase ? null : changeSide} onJump={() => { setMenuOpen(false); setJumping(true); }} onLogout={handleLogout} onNavigate={() => setMenuOpen(false)} />
            <div className="backdrop" onClick={() => setMenuOpen(false)} />
            <Tabs open={menuOpen} moreRef={phone ? menuButton : undefined} onMore={() => setMenuOpen(true)} />
            {sideHidden && !showcase && (
              <button type="button" className="btn btn-flat btn-icon side-open" ref={menuButton} inert={menuOpen} aria-label={t('Menu')} title={t('Menu')} aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
                <Icon name="menu" size={18} />
              </button>
            )}
            {!phone && showcase && <TopBar open={menuOpen} menuRef={menuButton} onMenu={() => setMenuOpen(true)} onJump={() => setJumping(true)} />}
          </>
        )}

        <main ref={mainRef} inert={menuOpen} onPointerDownCapture={rememberTouch} onClickCapture={onLinkClick}>
          <PageGuard place={location.pathname}>
          <Suspense fallback={<FetchState status="loading" what="the page" />}>
            <Routes>
              <Route path="/" element={<Navigate to="/library" replace />} />
              <Route path="/library" element={priv(<LibraryPage {...forLook} />)} />
              <Route path="/library/:shelf" element={priv(<LibraryPage {...forLook} />)} />
              <Route path="/book/:ebookId" element={priv(<BookPage key={location.pathname} />)} />
              {hasCatalogs && <Route path="/catalogs" element={priv(<CatalogsPage />)} />}
              <Route path="/read/:ebookId" element={priv(<BookRoute key={location.key} Reader={ReaderPage} Listen={ListenPage} />)} />
              <Route path="/notes" element={priv(<NotesPage />)} />
              <Route path="/words" element={priv(<WordsPage />)} />
              {hasReview && <Route path="/words/review" element={priv(<ReviewPage />)} />}
              {hasWriting && <Route path="/write" element={priv(<DraftsPage />)} />}
              {hasWriting && <Route path="/write/:draftId" element={priv(<DraftPage key={location.pathname} />)} />}
              <Route path="/stats" element={priv(<StatsPage />)} />
              <Route path="/settings" element={priv(<SettingsPage {...forLook} />)} />
              <Route path="/login" element={isApp ? <Navigate to="/library" replace /> : <LoginPage onLoggedIn={setUser} />} />
              <Route path="/about" element={user === null ? <AboutPage /> : priv(<Navigate to="/settings?tab=about" replace />)} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
          </PageGuard>
        </main>

        {jumping && loggedIn && <QuickJump commands={commands} onClose={() => setJumping(false)} />}
        {keysOpen && (
          <Dialog title={t('All the keys')} className="dialog-wide" onClose={() => setKeysOpen(false)}>
            <KeyList />
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => { setKeysOpen(false); navigate('/settings?tab=keys'); }}>{t('Change the keys')}</button>
              <button type="button" className="btn btn-primary" onClick={() => setKeysOpen(false)}>{t('Close')}</button>
            </div>
          </Dialog>
        )}
        {hasBackups && <Rescue />}
        {question && (
          <Dialog title={question.title} onClose={() => answer(false)}>
            <p>{question.text}</p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => answer(false)}>
                {t('Cancel')}
              </button>
              <button
                type="button"
                className={`btn ${question.calm ? 'btn-primary' : 'btn-danger'}`}
                onClick={() => answer(true)}
              >
                {question.action}
              </button>
            </div>
          </Dialog>
        )}
        {inTrash && <TrashDialog onClose={() => setInTrash(false)} />}
        <Hints />
        <AwakeNote {...awake} />
        {hasAudio && loggedIn && <Listening />}
        {hasAudio && loggedIn && !plain && <ListenBar />}
        {recordings && loggedIn && <Suspense fallback={null}><AddAudio found={recordings.found} onAdded={recordingsAdded} onClose={closeRecordings} /></Suspense>}
        {loggedIn && !reading && <FirstSteps asked={guide} onEnd={() => setGuide(null)} {...forLook} />}
        <div className={`toast${message && !message.gone ? ' show' : ''}`} role="status" onClick={hideToast}>
          {message && <i aria-hidden="true"><Icon name={message.action?.icon ?? 'info'} size={16} filled={message.action?.icon === 'bookmark'} /></i>}
          <span>{message?.text}</span>
          {message?.action?.label && (
            <button type="button" onClick={(e) => { e.stopPropagation(); toastEnd.current = undefined; hideToast(); message.action.onClick(); }}>{message.action.label}</button>
          )}
        </div>
      </div>
    </AppContext.Provider>
  );
}
