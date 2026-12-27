// SPDX-License-Identifier: AGPL-3.0-or-later
import { t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';

// a finger has no hover: one button on the cover opens this list
export default function BookMenu({ book, onAbout, onFavorite, onEdit, onDelete, onClose }) {
  return (
    <Dialog title={book.title} onClose={onClose}>
      <div className="book-menu">
        <button type="button" onClick={onAbout}><Icon name="info" /> {t('About the book')}</button>
        <button type="button" onClick={onFavorite}><Icon name="star" filled={book.favorite} /> {book.favorite ? t('Remove from favorites') : t('To favorites')}</button>
        <button type="button" onClick={onEdit}><Icon name="edit" /> {t('Edit')}</button>
        <button type="button" className="danger" onClick={onDelete}><Icon name="trash" /> {t('Delete')}</button>
      </div>
      <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button></div>
    </Dialog>
  );
}
