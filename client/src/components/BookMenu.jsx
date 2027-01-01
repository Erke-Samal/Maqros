// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Link } from 'react-router-dom';
import { openName } from '../utils/audioBook.js';
import { t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';

// the button under a cover, a long press on it and the right button of the mouse open this list.
// onShelf, onFind and onSelect are not everywhere, without them the row is not there
export default function BookMenu({ book, onAbout, onFavorite, onFinished, onShelf, onFind, onSelect, onEdit, onDelete, onClose }) {
  return (
    <Dialog title={book.title} onClose={onClose}>
      <div className="book-menu">
        <Link to={`/read/${book.id}`}><Icon name="play" /> {openName(book)}</Link>
        <button type="button" onClick={onAbout}><Icon name="info" /> {t('About the book')}</button>
        <button type="button" onClick={onFavorite}><Icon name="star" filled={book.favorite} /> {book.favorite ? t('Remove from favorites') : t('To favorites')}</button>
        <button type="button" onClick={onFinished}><Icon name={book.finished ? 'undo' : 'check'} /> {book.finished ? t('Not finished yet') : t('Mark as finished')}</button>
        {onShelf && <button type="button" onClick={onShelf}><Icon name="library" /> {t('To a shelf')}</button>}
        {onFind && <button type="button" onClick={onFind}><Icon name="search" /> {t('Find a cover')}</button>}
        {onSelect && <button type="button" onClick={onSelect}><Icon name="select" /> {t('Select')}</button>}
        <button type="button" onClick={onEdit}><Icon name="edit" /> {t('Edit')}</button>
        <button type="button" className="danger" onClick={onDelete}><Icon name="trash" /> {t('Delete')}</button>
      </div>
      <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button></div>
    </Dialog>
  );
}
