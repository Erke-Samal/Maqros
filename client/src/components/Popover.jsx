// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a button and a small window under it. quiet = only the icon, its name is in the tooltip. mark = something is chosen inside.
// a press outside or Esc closes it. children can be a function, it gets the one that closes
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { isStill } from '../utils/moves.js';
import { foldInto, unfold } from '../utils/unfold.js';
import useBack from '../utils/useBack.js';
import Icon from './Icon.jsx';

export default function Popover({ icon, label, quiet, mark, className = quiet ? 'btn btn-flat btn-icon' : 'btn btn-flat', children }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const button = useRef(null);
  const sheet = useRef(null);
  const id = useId();
  useBack(open, () => setOpen(false));
  useLayoutEffect(() => {
    if (!open) return;
    const element = sheet.current;
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // the list ends right under the button: the window must not be cut
    unfold(element, isStill());
    return () => {
      if (!isStill() && element.isConnected && !element.style.translate) foldInto(element); // a finger has moved it away itself
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPress = (e) => !box.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('focusin', onPress); // Tab goes out of it
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('focusin', onPress);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="popover-place" ref={box}>
      <button type="button" className={`${className}${mark ? ' marked' : ''}`} ref={button} aria-label={quiet ? label : undefined} title={quiet ? label : undefined} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <Icon name={icon} size={quiet ? 18 : 16} /> {!quiet && label}
      </button>
      <div id={id} ref={sheet} className="popover popover-under" role="group" aria-label={label} hidden={!open}>{typeof children === 'function' ? children(() => setOpen(false)) : children}</div>
    </div>
  );
}
