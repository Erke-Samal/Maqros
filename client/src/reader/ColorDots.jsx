// SPDX-License-Identifier: AGPL-3.0-or-later
import { setNoteStyle } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { isComputer } from '../utils/device.js';
import { COLORS } from './colors.js';

const SHOWN = Object.entries(COLORS).slice(0, setNoteStyle ? undefined : 4);

// round buttons. label = what a click does, value = the chosen colour, last = the one that the H key takes, style = the colors are shown on a letter
export default function ColorDots({ label, value, last, style, onPick }) {
  return (
    <span className="dots" role="group" aria-label={label}>
      {SHOWN.map(([name, color]) => (
        <button key={name} type="button" aria-pressed={value === undefined ? undefined : value === name} aria-label={`${label}: ${t(name)}`} title={`${label}: ${t(name)}${isComputer && last === name ? ' (H)' : ''}`} className={last === name ? 'last' : undefined} onClick={() => onPick(name)}>
          {style ? <b data-style={style} style={{ '--mark': color }}>A</b> : <span style={{ background: color }} />}
        </button>
      ))}
    </span>
  );
}
