// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { t } from '../i18n/index.js';

// "loading" or the error with a Try again button, the same on every page
export default function FetchState({ status, error, onRetry, what = 'books' }) {
  if (status === 'loading') {
    return (
      <div className="empty" role="status">
        <span className="spinner" />
        <p>{t('Loading {what}…', { what })}</p>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="empty" role="alert">
        <h2>{t('Could not load {what}', { what })}</h2>
        <p>{error}</p>
        {onRetry && (
          <button type="button" className="btn" onClick={onRetry}>
            {t('Try again')}
          </button>
        )}
      </div>
    );
  }
  return null;
}
