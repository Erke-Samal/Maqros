// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';

export default function NotFoundPage() {
  return (
    <section className="empty">
      <h1>404</h1>
      <p>{t('There is no such page.')}</p>
      <Link to="/library">{t('Back to the library')}</Link>
    </section>
  );
}
