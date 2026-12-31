// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { canCopyPicture, canShare } from '#api/platform.js';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import { SMALLEST, around, boxOf, gripAt, moved } from './cutBox.js';

const SMALL = 8; // a press without moving
const GRIPS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

// lies over the page while the reader chooses a piece of it. the frame stays and can be corrected, a button says what to do with it.
// free = a page is a picture, any piece of it can be taken. otherwise only whole pictures of the text.
// find(rect) = the box of the page or of the picture under it, in pixels of the window. onTake(action, box)
export default function CutLayer({ free, hint, find, onTake, onMiss, onCancel }) {
  const layer = useRef(null);
  const [box, setBox] = useState(null);
  const work = useRef(null); // { pointer, from: [x, y], grip, box }
  const [busy, setBusy] = useState(false);

  // the page is somewhere else now
  useEffect(() => {
    const forget = () => setBox(null);
    window.addEventListener('resize', forget);
    return () => window.removeEventListener('resize', forget);
  }, []);

  const spot = ([x, y]) => ({ left: x - 1, top: y - 1, right: x + 1, bottom: y + 1 });

  function start(e) {
    if (e.button || work.current || busy) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = [e.clientX, e.clientY];
    const near = e.pointerType === 'mouse' ? 10 : 24;
    work.current = { pointer: e.pointerId, from, grip: free && box ? gripAt(box, from, near) : null, box };
  }

  const isPress = (e) => Math.hypot(e.clientX - work.current.from[0], e.clientY - work.current.from[1]) < SMALL;

  function next(e) {
    const { from, grip, box: before } = work.current;
    if (!grip) return boxOf(from, [e.clientX, e.clientY]);
    return moved(before, grip, [e.clientX - from[0], e.clientY - from[1]], layer.current.getBoundingClientRect());
  }

  function move(e) {
    if (work.current?.pointer !== e.pointerId || isPress(e)) return;
    setBox(next(e));
  }

  function finish(e) {
    if (work.current?.pointer !== e.pointerId) return;
    const { from, grip, box: before } = work.current;
    const pressed = isPress(e);
    const now = pressed ? null : next(e);
    work.current = null;
    if (grip) return setBox(now ?? before);
    if (free) {
      const page = find(pressed ? spot(from) : now);
      if (!page) return setBox(before);
      if (pressed) return setBox(around(from, page));
      const small = now.right - now.left < SMALLEST / 2 || now.bottom - now.top < SMALLEST / 2;
      return setBox(small ? around(from, page) : now);
    }
    const picture = find(pressed ? spot(from) : now);
    setBox(picture ?? before);
    if (!picture) onMiss();
  }

  function cancel(e) {
    if (work.current?.pointer !== e.pointerId) return;
    setBox(work.current.box);
    work.current = null;
  }

  function takePage() {
    const { left, top, right, bottom } = layer.current.getBoundingClientRect();
    const page = find({ left, top, right, bottom });
    if (page) setBox(page);
  }

  async function take(action) {
    setBusy(true);
    try {
      await onTake(action, box);
    } finally {
      setBusy(false);
    }
  }

  const origin = layer.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
  const button = (label, icon, act, more = {}) => <button type="button" onClick={act} disabled={busy} {...more}><Icon name={icon} size={18} /><span>{label}</span></button>;
  return (
    <div ref={layer} className="cut-layer" data-empty={!box || undefined} onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}>
      {box && (
        <span className="cut-box" style={{ left: box.left - origin.left, top: box.top - origin.top, width: box.right - box.left, height: box.bottom - box.top }}>
          {free && GRIPS.map((name) => <i key={name} data-grip={name} />)}
        </span>
      )}
      {/* a press on the buttons must not begin a new frame */}
      <div className="cut-bar" role="toolbar" aria-label={t('Cut out a picture')} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
        {!box && <p>{hint}</p>}
        <div>
          {box && button(t('Card'), 'review', () => take('card'))}
          {box && button(t('Save'), 'download', () => take('save'))}
          {box && canCopyPicture && button(t('Copy'), 'copy', () => take('copy'))}
          {box && canShare && button(t('Send'), 'share', () => take('share'))}
          {free && button(t('Whole page'), 'expand', takePage)}
          {button(t('Cancel'), 'close', onCancel, { disabled: false })}
        </div>
      </div>
    </div>
  );
}
