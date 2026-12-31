// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import Icon from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { formatTime } from '../../utils/format.js';
import { placeOf } from '../../utils/lastPlace.js';

export const isReading = (book) => book.position && book.progress < 0.99;
export const percentOf = (book) => `${Math.round(book.progress * 100)}%`;
export const Bar = ({ book }) => <span className="progress"><span style={{ width: percentOf(book) }} /></span>;

// "35% read · 4 h to the end"
export function placeText(book) {
  const { minutes } = placeOf(book);
  return `${t('{percent} read', { percent: percentOf(book) })}${minutes > 0 ? ` · ${t('{time} to the end', { time: formatTime(minutes * 60) })}` : ''}`;
}

export const MoreButton = ({ book, onMenu }) => (
  <button type="button" className="book-more" aria-haspopup="dialog" aria-label={t('Actions: {title}', book)} title={t('More')} onClick={() => onMenu(book)}>
    <Icon name="more" size={20} />
  </button>
);
