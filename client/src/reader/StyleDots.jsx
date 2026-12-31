// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { t } from '../i18n/index.js';

const NAMES = { '': 'Marker', line: 'Underline', wave: 'Wavy line', strike: 'Strike out' };

// how the text is marked: a letter with this mark on it
export default function StyleDots({ value, onPick }) {
  return (
    <span className="dots style-dots" role="group" aria-label={t('How to mark')}>
      {Object.entries(NAMES).map(([style, name]) => (
        <button key={name} type="button" aria-pressed={(value ?? '') === style} aria-label={t(name)} title={t(name)} onClick={() => onPick(style)}>
          <b data-style={style || 'marker'}>A</b>
        </button>
      ))}
    </span>
  );
}
