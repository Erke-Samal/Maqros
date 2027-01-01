// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the slider of the place in the book. the book goes with it, and a small sign over it says which chapter it is
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/index.js';
import { partName } from '../utils/reference.js';

const PAUSE = 1500; // ms, after it a key begins a new way

// onMove(fraction, pull): the moves with one number are one jump for the button "Back"
export default function PlaceLine({ place, chapter, rtl, ticks, onMove }) {
  const [pulled, setPulled] = useState(false);
  const pull = useRef({ id: 0, at: 0 });
  useEffect(() => {
    if (!pulled) return;
    const end = () => setPulled(false); // the finger can be far from the line already
    const ends = ['pointerup', 'pointercancel', 'blur'];
    ends.forEach((name) => window.addEventListener(name, end));
    return () => ends.forEach((name) => window.removeEventListener(name, end));
  }, [pulled]);

  function begin() {
    pull.current.id += 1;
    setPulled(true);
  }

  function move(e) {
    const now = Date.now();
    if (!pulled && now - pull.current.at > PAUSE) pull.current.id += 1;
    pull.current.at = now;
    onMove(Number(e.target.value), pull.current.id);
  }

  const part = place?.fraction ?? 0;
  const where = place && partName(place.at);
  return (
    <div className="place-line" dir={rtl ? 'rtl' : undefined}>
      <input
        type="range"
        dir={rtl ? 'rtl' : undefined}
        min="0"
        max="1"
        step="any"
        value={part}
        disabled={!place}
        onPointerDown={begin}
        onChange={move}
        aria-label={t('Place in the book')}
        aria-valuetext={[chapter, where].filter(Boolean).join(', ')}
      />
      {ticks.map((tick) => <span key={tick} aria-hidden="true" style={{ insetInlineStart: `calc(8px + ${tick} * (100% - 16px))` }} />)}
      {pulled && place && <div className="place-sign" aria-hidden="true" style={{ '--at': part }}>{chapter && <b>{chapter}</b>}<i>{where}</i></div>}
    </div>
  );
}
