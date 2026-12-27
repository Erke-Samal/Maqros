// SPDX-License-Identifier: AGPL-3.0-or-later
// the two styles of the program, each one is a small picture of itself
import { t } from '../i18n/index.js';
import { APP_STYLES, isDark, withStyle } from '../theme.js';

export default function StyleChoice({ look, onLook }) {
  return (
    <div className="style-choice" role="group" aria-label={t('Style')}>
      {Object.entries(APP_STYLES).map(([id, { label, about }]) => (
        <button key={id} type="button" data-style={id} aria-pressed={look.style === id} onClick={() => onLook(withStyle(look, id))}>
          <span className="style-picture" data-mode={isDark(look) ? 'dark' : 'light'} aria-hidden="true">
            <i /><b>{t('Library')}</b><u /><u /><u />
          </span>
          <strong>{t(label)}</strong>
          <small>{t(about)}</small>
        </button>
      ))}
    </div>
  );
}
