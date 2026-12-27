// SPDX-License-Identifier: AGPL-3.0-or-later
import { t } from '../i18n/index.js';
import { COLORS } from './colors.js';

// four round buttons. label = what a click does, value = the chosen colour
export default function ColorDots({ label, value, onPick }) {
  return (
    <span className="dots" role="group" aria-label={label}>
      {Object.entries(COLORS).map(([name, color]) => (
        <button key={name} type="button" aria-pressed={value === undefined ? undefined : value === name} aria-label={`${label}: ${t(name)}`} title={`${label}: ${t(name)}`} onClick={() => onPick(name)}>
          <span style={{ background: color }} />
        </button>
      ))}
    </span>
  );
}
