// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the showcase on a computer: the main places in one line above the page, everything else is behind the menu button
import { Link, useLocation } from 'react-router-dom';
import { t } from '../i18n/index.js';
import { useUpdates } from '../utils/updates.js';
import Icon from './Icon.jsx';

const PLACES = [
  { to: '/library', label: 'Home', here: /^\/library\/?$/ },
  { to: '/library/all', label: 'Library', here: /^\/(library\/.+|book\/)/ },
  { to: '/notes', label: 'Notes', here: /^\/notes/ },
  { to: '/words', label: 'Words', here: /^\/words/ },
];

export default function TopBar({ open, menuRef, onMenu, onJump }) {
  const { pathname } = useLocation();
  const { news } = useUpdates();
  return (
    <header className="top-bar" inert={open}>
      <button type="button" className="btn btn-flat btn-icon" ref={menuRef} aria-label={t('Menu')} title={t('Menu')} aria-expanded={open} onClick={onMenu}>
        <Icon name="menu" size={18} />
        {news && <i className="news-dot" role="img" aria-label={t('A new version is out')} />}
      </button>
      <nav className="top-places" aria-label={t('Main')}>
        {PLACES.map(({ to, label, here }) => <Link key={to} to={to} aria-current={here.test(pathname) ? 'page' : undefined}>{t(label)}</Link>)}
      </nav>
      {/* the shelf has its own search */}
      {!pathname.startsWith('/library/') && <button type="button" className="btn btn-flat btn-icon" aria-label={t('Quick jump')} title={t('Quick jump')} onClick={onJump}><Icon name="search" size={18} /></button>}
    </header>
  );
}
