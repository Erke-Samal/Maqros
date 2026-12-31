// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useLayoutEffect, useRef, useState } from 'react';
import { setNoteStyle } from '#api/libraryApi.js';
import { ownsMenu } from '#api/platform.js';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import useLeave from '../utils/useLeave.js';
import ColorDots from './ColorDots.jsx';
import { lastColor, lastStyle, rememberStyle } from './colors.js';
import StyleDots from './StyleDots.jsx';

const SYSTEM_MENU = 64; // the menu of the phone and the space around it

// over the text. after a long press this place belongs to the menu of the system, then under the text and its two handles
function menuTop({ y, below, finger }, height) {
  if (finger && ownsMenu) { // alone with the text: over it, or under its two handles
    if (y - height - 10 >= 12) return y - height - 10;
    return below + 34 + height + 8 < window.innerHeight ? below + 34 : window.innerHeight - height - 70;
  }
  if (!finger) return y - height - 10 >= 60 ? y - height - 10 : below + 10; // in a narrow window the menu has two rows
  // over the first lines there is no room for the menu of the system, it goes under the text too
  const under = below + 34 + (y < SYSTEM_MENU ? SYSTEM_MENU : 0);
  if (under + height + 8 < window.innerHeight) return under;
  const over = y - SYSTEM_MENU - height;
  return over > 8 ? over : window.innerHeight - height - 70; // almost the whole page is selected
}

// what can be done with the selected text. actions = [{ icon, label, onClick }], an empty place is skipped
export default function SelectionMenu({ selection, onColor, actions }) {
  const box = useRef(null);
  const [style, setStyle] = useState(lastStyle);
  useLeave(box);
  useLayoutEffect(() => {
    const menu = box.current;
    const top = menuTop(selection, menu.offsetHeight);
    const half = menu.offsetWidth / 2 + 8; // the whole menu stays on the screen
    menu.style.top = `${top}px`;
    menu.style.left = `${Math.max(Math.min(selection.x, window.innerWidth - half), half)}px`;
    menu.style.transformOrigin = top < selection.y ? '50% 100%' : '50% 0'; // it grows out of the text
  }, [selection]);
  return (
    <div className="selection-menu" ref={box}>
      {onColor && (
        <div className="selection-marks">
          {setNoteStyle && <StyleDots value={style} onPick={(name) => { setStyle(name); rememberStyle(name); }} />}
          <ColorDots label={t('Highlight')} last={lastColor()} style={style} onPick={(color) => onColor(color, style)} />
        </div>
      )}
      <div className="selection-actions">
        {actions.filter(Boolean).map(({ icon, label, onClick }) => (
          <button key={icon} type="button" onClick={onClick}><Icon name={icon} size={17} /><span>{label}</span></button>
        ))}
      </div>
    </div>
  );
}
