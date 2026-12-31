// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { setNoteStyle } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { isComputer } from '../utils/device.js';
import { COLORS } from './colors.js';

const SHOWN = Object.entries(COLORS).slice(0, setNoteStyle ? undefined : 4);

// round buttons. label = what a click does, value = the chosen colour, last = the one that the H key takes, style = the colors are shown on a letter,
// only = the colors to choose from
export default function ColorDots({ label, value, last, style, only, onPick }) {
  return (
    <span className="dots color-dots" role="group" aria-label={label}>
      {SHOWN.filter(([name]) => !only || only.has(name)).map(([name, color], i) => (
        <button key={name} type="button" aria-pressed={value === undefined ? undefined : value === name} aria-label={`${label}: ${t(name)}`} title={`${label}: ${t(name)}${isComputer && last === name ? ' (H)' : ''}`} className={last === name ? 'last' : undefined} onClick={() => onPick(name)}>
          {style ? <b data-style={style} style={{ '--mark': color }}>A</b> : <span style={{ background: color, '--i': i }} />}
        </button>
      ))}
    </span>
  );
}
