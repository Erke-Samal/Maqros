// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the screen is about to go out: nobody has touched the book for a long time
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';

export default function AwakeNote({ left, stay }) {
  if (left === null) return null;
  return (
    <div className="awake-note" role="alertdialog" aria-label={t('The screen goes out soon')}>
      <i aria-hidden="true"><Icon name="moon" size={18} /></i>
      <p>
        <strong>{t('The screen goes out soon')}</strong>
        <span role="timer">{t('Nothing was pressed for a long time. {seconds} s left', { seconds: left })}</span>
      </p>
      <div>
        <button type="button" className="btn btn-primary" onClick={() => stay()}>{t('Leave it on')}</button>
        <button type="button" className="btn" onClick={() => stay(true)}>{t('An hour more')}</button>
      </div>
    </div>
  );
}
