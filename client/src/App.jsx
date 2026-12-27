// SPDX-License-Identifier: AGPL-3.0-or-later
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { AppContext } from './context/AppContext.js';
import { getMe, logout, setUnauthorizedHandler } from '#api/authApi.js';
import { isApp, onLink, paintBars, quit } from '#api/platform.js';
import { hasCatalogs } from '#api/catalogApi.js';
import { hasReview } from '#api/reviewApi.js';
import { loadTexts, setTexts, t } from './i18n/index.js';
import { applyLook, isDark, loadLook, onSystemMode, saveLook } from './theme.js';
import Sidebar from './components/Sidebar.jsx';
import Dialog from './components/Dialog.jsx';
import Icon from './components/Icon.jsx';
import FetchState from './components/FetchState.jsx';
import LibraryPage from './pages/LibraryPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import useBack from './utils/useBack.js';

// the library is here at once, the other pages come right after it, so the first screen does not wait for them
const PAGES = {
  Catalogs: () => import('./pages/CatalogsPage.jsx'),
  Notes: () => import('./pages/NotesPage.jsx'),
  Settings: () => import('./pages/SettingsPage.jsx'),
  Stats: () => import('./pages/StatsPage.jsx'),
  Review: () => import('./pages/ReviewPage.jsx'),
  Words: () => import('./pages/WordsPage.jsx'),
  About: () => import('./pages/AboutPage.jsx'),
  Reader: () => import('./pages/ReaderPage.jsx'),
};
const [CatalogsPage, NotesPage, SettingsPage, StatsPage, ReviewPage, WordsPage, AboutPage, ReaderPage] = Object.values(PAGES).map(lazy);

export default function App({ firstLanguage }) {
  const navigate = useNavigate();
  const location = useLocation();
  // undefined = we don't know yet, null = guest
  const [user, setUser] = useState(undefined);
  const [message, setMessage] = useState('');
  const [question, setQuestion] = useState(null); // { title, text, action, onYes, onNo, calm }, calm = nothing is deleted
  const [look, setLook] = useState(loadLook);
  const [language, setLanguage] = useState(firstLanguage);
  const [menuOpen, setMenuOpen] = useState(false);
  useBack(menuOpen, () => setMenuOpen(false));
  const toastTimer = useRef();

  const toast = useCallback((text) => {
    setMessage(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setMessage(''), 4000);
  }, []);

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
    const onKey = (e) => e.ctrlKey && e.code === 'KeyQ' && !e.defaultPrevented && quit();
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
      await logout();
      setUser(null);
      navigate('/login');
    } catch (err) {
      toast(err.message); // the cookie is still there, so don't pretend
    }
  }

  const shared = useMemo(() => ({ user, toast, confirm: setQuestion }), [user, toast]);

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
            <Sidebar user={user} onLogout={handleLogout} onNavigate={() => setMenuOpen(false)} />
            <div className="backdrop" onClick={() => setMenuOpen(false)} />
            <div className="topbar">
              <button type="button" className="btn btn-flat btn-icon" aria-label={t('Menu')} onClick={() => setMenuOpen(true)}>
                <Icon name="menu" />
              </button>
              <strong>Maqros</strong>
            </div>
          </>
        )}

        <main>
          <Suspense fallback={<FetchState status="loading" what="the page" />}>
            <Routes>
              <Route path="/" element={<Navigate to="/library" replace />} />
              <Route path="/library" element={priv(<LibraryPage {...forLook} />)} />
              <Route path="/library/:shelf" element={priv(<LibraryPage {...forLook} />)} />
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
          {message}
        </div>
      </div>
    </AppContext.Provider>
  );
}
