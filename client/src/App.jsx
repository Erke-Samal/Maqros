// SPDX-License-Identifier: AGPL-3.0-or-later
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Routes, Route, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { AppContext } from './context/AppContext.js';
import { getMe, logout, setUnauthorizedHandler } from '#api/authApi.js';
import { isApp, onLink, paintBars, quit } from '#api/platform.js';
import { hasCatalogs } from '#api/catalogApi.js';
import { getEbooks } from '#api/libraryApi.js';
import { getNoteReview, getReview, hasReview } from '#api/reviewApi.js';
import { loadTexts, setTexts, t } from './i18n/index.js';
import { applyLook, isDark, loadLook, onSystemMode, saveLook } from './theme.js';
import Sidebar from './components/Sidebar.jsx';
import Dialog from './components/Dialog.jsx';
import QuickJump from './components/QuickJump.jsx';
import Icon from './components/Icon.jsx';
import FetchState from './components/FetchState.jsx';
import LibraryPage from './pages/LibraryPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import { finishAllTrash } from './utils/noteTrash.js';
import { shelvesOf } from './utils/shelves.js';
import useBack from './utils/useBack.js';

// the library is here at once, the other pages come right after it, so the first screen does not wait for them
const PAGES = {
  Book: () => import('./pages/BookPage.jsx'),
  Catalogs: () => import('./pages/CatalogsPage.jsx'),
  Notes: () => import('./pages/NotesPage.jsx'),
  Settings: () => import('./pages/SettingsPage.jsx'),
  Stats: () => import('./pages/StatsPage.jsx'),
  Review: () => import('./pages/ReviewPage.jsx'),
  Words: () => import('./pages/WordsPage.jsx'),
  About: () => import('./pages/AboutPage.jsx'),
  Reader: () => import('./pages/ReaderPage.jsx'),
};
const [BookPage, CatalogsPage, NotesPage, SettingsPage, StatsPage, ReviewPage, WordsPage, AboutPage, ReaderPage] = Object.values(PAGES).map(lazy);

export default function App({ firstLanguage }) {
  const navigate = useNavigate();
  const location = useLocation();
  // undefined = we don't know yet, null = guest
  const [user, setUser] = useState(undefined);
  const [message, setMessage] = useState(null); // { text, action }
  const [question, setQuestion] = useState(null); // { title, text, action, onYes, onNo, calm }, calm = nothing is deleted
  const [look, setLook] = useState(loadLook);
  const [language, setLanguage] = useState(firstLanguage);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shelves, setShelves] = useState([]); // in the sidebar, the pages with the list of books send it
  const [due, setDue] = useState(0); // cards for the review of today
  const [jumping, setJumping] = useState(false); // Ctrl K
  useBack(menuOpen, () => setMenuOpen(false));
  const menuButton = useRef(null);
  const toastTimer = useRef();
  const toastEnd = useRef();

  const hideToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setMessage(null);
    toastEnd.current?.();
    toastEnd.current = undefined;
  }, []);

  // action = { label, onClick, onEnd }: a button in the message. onEnd = the message is gone, it is too late to press
  const toast = useCallback((text, action) => {
    hideToast();
    setMessage({ text, action });
    toastEnd.current = action?.onEnd;
    toastTimer.current = setTimeout(hideToast, action ? 8000 : 4000);
  }, [hideToast]);

  // the page can be closed before the message goes away
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && toastEnd.current && hideToast();
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [hideToast]);

  // the menu of a phone: the keyboard goes into it and comes back to its button
  useEffect(() => {
    if (!menuOpen) return;
    const button = menuButton.current;
    const close = () => setMenuOpen(false);
    const onKey = (e) => e.key === 'Escape' && close();
    const wide = window.matchMedia('(min-width: 801px)');
    document.querySelector('.sidebar a')?.focus();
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
    if (!isApp) return;
    // in an open book the key goes to ReaderPage
    const onKey = (e) => e.ctrlKey && e.code === 'KeyQ' && !e.defaultPrevented && finishAllTrash().then(quit);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => onLink((path) => (path ? navigate(path) : toast(t('This link does not open a book')))), [navigate, toast]);

  // the reader takes the whole window, a guest has nothing to see in the sidebar
  const reading = location.pathname.startsWith('/read/');
  const plain = !user || reading;

  useEffect(() => {
    const show = () => {
      applyLook(look);
      if (!reading) paintBars(getComputedStyle(document.documentElement).getPropertyValue('--sidebar'), isDark(look));
    };
    show();
    return onSystemMode(show);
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

  useEffect(() => {
    if (!loggedIn) return;
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyK' || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      setJumping(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loggedIn]);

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

  function changeLook(next) {
    saveLook(next);
    setLook(next);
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
      setUser(null);
      navigate('/login');
    } catch (err) {
      toast(err.message); // the cookie is still there, so don't pretend
    }
  }

  const shared = useMemo(() => ({ user, toast, confirm: setQuestion, onBooks }), [user, toast, onBooks]);

  const forLook = { look, onLook: changeLook, language, onLanguage: changeLanguage };

  // pages only for logged in users
  const priv = (page) => {
    if (user === undefined) return <FetchState status="loading" what="your account" />;
    return user ? page : <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  };

  return (
    <AppContext.Provider value={shared}>
      <div className={`app${menuOpen ? ' menu-open' : ''}${plain ? ' app-plain' : ''}`}>
        {!plain && (
          <>
            <Sidebar user={user} shelves={shelves} due={due} onJump={() => { setMenuOpen(false); setJumping(true); }} onLogout={handleLogout} onNavigate={() => setMenuOpen(false)} />
            <div className="backdrop" onClick={() => setMenuOpen(false)} />
            <div className="topbar" inert={menuOpen}>
              <button type="button" className="btn btn-flat btn-icon" ref={menuButton} aria-label={t('Menu')} aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
                <Icon name="menu" />
              </button>
              <strong>Maqros</strong>
            </div>
          </>
        )}

        <main inert={menuOpen}>
          <Suspense fallback={<FetchState status="loading" what="the page" />}>
            <Routes>
              <Route path="/" element={<Navigate to="/library" replace />} />
              <Route path="/library" element={priv(<LibraryPage {...forLook} />)} />
              <Route path="/library/:shelf" element={priv(<LibraryPage {...forLook} />)} />
              <Route path="/book/:ebookId" element={priv(<BookPage key={location.pathname} />)} />
              {hasCatalogs && <Route path="/catalogs" element={priv(<CatalogsPage />)} />}
              <Route path="/read/:ebookId" element={priv(<ReaderPage key={location.key} />)} />
              <Route path="/notes" element={priv(<NotesPage />)} />
              <Route path="/words" element={priv(<WordsPage />)} />
              {hasReview && <Route path="/words/review" element={priv(<ReviewPage />)} />}
              <Route path="/stats" element={priv(<StatsPage />)} />
              <Route path="/settings" element={priv(<SettingsPage {...forLook} />)} />
              <Route path="/login" element={isApp ? <Navigate to="/library" replace /> : <LoginPage onLoggedIn={setUser} />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </main>

        {jumping && loggedIn && <QuickJump onClose={() => setJumping(false)} />}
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
        <div className={`toast${message ? ' show' : ''}`} role="status">
          {message?.text}
          {message?.action && (
            <button type="button" onClick={() => { toastEnd.current = undefined; hideToast(); message.action.onClick(); }}>{message.action.label}</button>
          )}
        </div>
      </div>
    </AppContext.Provider>
  );
}
