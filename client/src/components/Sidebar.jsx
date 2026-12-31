// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Link, NavLink, useLocation } from 'react-router-dom';
import { hasCatalogs } from '#api/catalogApi.js';
import { hasWriting } from '#api/draftApi.js';
import { hasReview } from '#api/reviewApi.js';
import { isApp } from '#api/platform.js';
import { t } from '../i18n/index.js';
import { isComputer } from '../utils/device.js';
import { combosOf } from '../utils/keys.js';
import { useUpdates } from '../utils/updates.js';
import Icon from './Icon.jsx';
import { Caps, useKeys } from './KeyList.jsx';

// inTabs = a phone has it in the row at the bottom, see Tabs.jsx
function Item({ to, icon, label, count, inTabs, children }) {
  return (
    <NavLink to={to} end className={({ isActive }) => `side-item${isActive ? ' active' : ''}${inTabs ? ' in-tabs' : ''}`}>
      <Icon name={icon} />
      <span>{label}</span>
      {count > 0 && <b className="side-count">{count}</b>}
      {children}
    </NavLink>
  );
}

// a group of the library is in the address after "?", NavLink does not look there
function LibraryItem({ to = '/library', icon, label, inTabs }) {
  const { pathname, search } = useLocation();
  const here = `${pathname}${search}` === to || (pathname === '/library' && to === '/library' && !new URLSearchParams(search).get('shelf'));
  return (
    <Link to={to} className={`side-item${here ? ' active' : ''}${inTabs ? ' in-tabs' : ''}`} aria-current={here ? 'page' : undefined}>
      <Icon name={icon} />
      <span>{label}</span>
    </Link>
  );
}

const shelfPath = (name) => `/library?${new URLSearchParams({ shelf: name })}`; // the same letters as setSearchParams writes

// shelves = own shelves of the reader, due = cards that wait for the review
// showcase = the library has a first page of its own. onSide = hides the panel or, when it is over the page (hidden), keeps it open
export default function Sidebar({ user, shelves, due, showcase, hidden, onSide, onJump, onLogout, onNavigate }) {
  const keys = useKeys();
  const { news } = useUpdates();
  return (
    // on a phone it is the sheet of "More", any click on a link closes it
    <aside className="sidebar" onClick={(e) => e.target.closest('a') && onNavigate()}>
      <div className="side-top">
        <Link to="/library" className="logo">
          <img src="/book.svg" alt="" width="28" height="28" />
          Maqros
        </Link>
        {onSide && (
          <button type="button" className="btn btn-flat btn-icon side-hide" aria-label={hidden ? t('Keep the side panel open') : t('Hide the side panel')} title={hidden ? t('Keep the side panel open') : t('Hide the side panel')} onClick={onSide}>
            <Icon name="side" size={18} />
          </button>
        )}
      </div>

      <button type="button" className="side-jump" onClick={onJump}><Icon name="search" size={16} /> <span>{t('Quick jump')}</span> {isComputer && combosOf('palette', keys)[0] && <Caps combo={combosOf('palette', keys)[0]} />}</button>

      <nav aria-label={t('Main')}>
        <h2>{t('Library')}</h2>
        {showcase && <LibraryItem icon="home" label={t('Home')} inTabs />}
        {showcase ? <Item to="/library/all" icon="books" label={t('All books')} /> : <LibraryItem icon="books" label={t('All books')} inTabs />}
        <Item to="/library/reading" icon="library" label={t('Reading now')} />
        <Item to="/library/favorites" icon="star" label={t('Favorites')} />
        <Item to="/library/finished" icon="check" label={t('Finished')} />
        {hasCatalogs && <Item to="/catalogs" icon="globe" label={t('Find books')} />}

        {shelves.length > 0 && <h2>{t('Shelves')}</h2>}
        {shelves.map((name) => <LibraryItem key={name} to={shelfPath(name)} icon="folder" label={name} />)}

        <h2>{t('Notes')}</h2>
        <Item to="/notes" icon="note" label={t('Notes & thoughts')} inTabs />
        <Item to="/words" icon="tag" label={t('Words')} inTabs />
        {hasReview && <Item to="/words/review" icon="review" label={t('Review')} count={due} />}
        {hasWriting && <Item to="/write" icon="quill" label={t('My texts')} />}
        <Item to="/stats" icon="chart" label={t('Reading time')} />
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
        <Item to={news ? '/settings?tab=about' : '/settings'} icon="gear" label={t('Settings')}>
          {news && <i className="news-dot" role="img" aria-label={t('A new version is out')} />}
        </Item>
      </div>
    </aside>
  );
}
