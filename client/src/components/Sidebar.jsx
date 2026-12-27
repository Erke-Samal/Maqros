// SPDX-License-Identifier: AGPL-3.0-or-later
import { Link, NavLink } from 'react-router-dom';
import { hasCatalogs } from '#api/catalogApi.js';
import { isApp } from '#api/platform.js';
import { LANGUAGES, t } from '../i18n/index.js';
import Icon from './Icon.jsx';

function Item({ to, icon, label }) {
  return (
    <NavLink to={to} end className="side-item">
      <Icon name={icon} />
      <span>{label}</span>
    </NavLink>
  );
}

export default function Sidebar({ user, mode, onToggleMode, language, onLanguage, onLogout, onNavigate }) {
  return (
    // any click on a link closes the panel on a phone
    <aside className="sidebar" onClick={(e) => e.target.closest('a') && onNavigate()}>
      <Link to="/library" className="logo">
        <img src="/book.svg" alt="" width="28" height="28" />
        Maqros
      </Link>

      <nav aria-label={t('Main')}>
        <h2>{t('Library')}</h2>
        <Item to="/library" icon="books" label={t('All books')} />
        <Item to="/library/reading" icon="library" label={t('Reading now')} />
        <Item to="/library/favorites" icon="star" label={t('Favorites')} />
        <Item to="/library/finished" icon="check" label={t('Finished')} />
        {hasCatalogs && <Item to="/catalogs" icon="globe" label={t('Catalogs')} />}

        <h2>{t('Notes')}</h2>
        <Item to="/notes" icon="note" label={t('Notes & thoughts')} />
        <Item to="/words" icon="tag" label={t('Words')} />
        <NavLink to="/stats" className="side-item">
          <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M5 20v-6M12 20V4M19 20v-10" />
          </svg>
          <span>{t('Reading time')}</span>
        </NavLink>
      </nav>

      <div className="side-bottom">
        {!isApp && (
          <div className="side-user">
            <Icon name="user" />
            <span>{user.name}</span>
            <button type="button" className="btn btn-flat btn-small" onClick={onLogout}>
              {t('Log out')}
            </button>
          </div>
        )}
        <label className="side-language">
          <Icon name="globe" size={16} />
          <select value={language} onChange={(e) => onLanguage(e.target.value)} aria-label={t('Language')}>
            {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
        <div className="side-row">
          <button type="button" className="btn btn-flat btn-small" onClick={onToggleMode}>
            <Icon name={mode === 'dark' ? 'sun' : 'moon'} size={16} />
            {mode === 'dark' ? t('Light') : t('Dark')}
          </button>
          <Link to="/about" className="btn btn-flat btn-small">
            <Icon name="info" size={16} />
            {t('About')}
          </Link>
        </div>
      </div>
    </aside>
  );
}
