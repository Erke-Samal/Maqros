// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a phone: the places that are opened most often lie under the thumb, everything else is one touch further
import { Link, useLocation } from 'react-router-dom';
import { t } from '../i18n/index.js';
import { useUpdates } from '../utils/updates.js';
import Icon from './Icon.jsx';

const PLACES = [
  ['/library', 'books', 'Books', /^\/(library|book)(\/|$)/],
  ['/notes', 'note', 'Notes', /^\/notes/],
  ['/words', 'tag', 'Words', /^\/words(?!\/review)/],
];

export default function Tabs({ open, onMore, moreRef }) {
  const { pathname } = useLocation();
  const { news } = useUpdates();
  const here = PLACES.findIndex(([, , , place]) => place.test(pathname));
  return (
    <nav className="bottom-tabs" aria-label={t('Main')} inert={open}>
      {PLACES.map(([to, icon, label], i) => (
        <Link key={to} to={to} className="bottom-tab" aria-current={i === here ? 'page' : undefined}>
          <Icon name={icon} />
          <span>{t(label)}</span>
        </Link>
      ))}
      <button type="button" data-about={t('The library, notes, words and settings')} className={`bottom-tab${here < 0 ? ' active' : ''}`} ref={moreRef} aria-haspopup="true" aria-expanded={open} onClick={onMore}>
        <Icon name="more" />
        <span>{t('More')}</span>
        {news && <i className="news-dot" role="img" aria-label={t('A new version is out')} />}
      </button>
    </nav>
  );
}
