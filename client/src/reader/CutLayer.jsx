// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { t } from '../i18n/index.js';

const SMALL = 8; // a press without moving takes what is under it

// lies over the page while the reader draws a rectangle around a formula. onCut({ left, top, right, bottom })
export default function CutLayer({ hint, onCut, onCancel }) {
  const [drawn, setDrawn] = useState(null); // { from: [x, y], to: [x, y], origin }

  function start(e) {
    if (e.button) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const { left, top } = e.currentTarget.getBoundingClientRect();
    const at = [e.clientX, e.clientY];
    setDrawn({ from: at, to: at, origin: [left, top] });
  }

  const boxOf = ({ from, to }) => ({ left: Math.min(from[0], to[0]), top: Math.min(from[1], to[1]), right: Math.max(from[0], to[0]), bottom: Math.max(from[1], to[1]) });

  function finish(e) {
    if (!drawn) return;
    const box = boxOf({ ...drawn, to: [e.clientX, e.clientY] });
    setDrawn(null);
    const pressed = box.right - box.left < SMALL && box.bottom - box.top < SMALL;
    onCut(pressed ? { left: box.left - 1, top: box.top - 1, right: box.right + 1, bottom: box.bottom + 1, pressed } : box);
  }

  const box = drawn && boxOf(drawn);
  return (
    <div className="cut-layer" onPointerDown={start} onPointerMove={(e) => drawn && setDrawn({ ...drawn, to: [e.clientX, e.clientY] })} onPointerUp={finish} onPointerCancel={() => setDrawn(null)}>
      {box ? (
        <span className="cut-box" style={{ left: box.left - drawn.origin[0], top: box.top - drawn.origin[1], width: box.right - box.left, height: box.bottom - box.top }} />
      ) : (
        <p>
          {hint}
          {/* a phone has no Esc. the press must not begin a rectangle */}
          <button type="button" className="btn btn-small" title="Esc" onPointerDown={(e) => e.stopPropagation()} onClick={onCancel}>{t('Cancel')}</button>
        </p>
      )}
    </div>
  );
}
