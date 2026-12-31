// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/index.js';
import { onAction } from './actions.js';

// only a few lines are bright. a mouse leads the ruler, a finger holds a small handle: the page stays where it is.
// the handle looks out from the edge where the page was touched last, and goes pale when nothing happens
export default function Ruler({ ref, lines }) {
  const from = useRef(null);
  const [side, setSide] = useState('right');
  useEffect(() => onAction((e) => {
    if (e.type !== 'pointerdown' || e.pointerType === 'mouse' || !ref.current) return;
    const frame = e.view?.frameElement;
    const inside = frame?.getBoundingClientRect();
    const x = inside ? inside.left + (e.clientX * inside.width) / frame.offsetWidth : e.clientX;
    const box = ref.current.getBoundingClientRect();
    if (x >= box.left && x <= box.right) setSide(x < box.left + box.width / 2 ? 'left' : 'right');
  }), [ref]);

  const move = (y) => {
    const { height } = ref.current.getBoundingClientRect();
    ref.current.style.setProperty('--y', `${Math.min(Math.max(y, lines / 2), height - lines / 2)}px`);
  };
  const middle = () => {
    const bar = ref.current.querySelector('.ruler-handle').getBoundingClientRect();
    return bar.top + bar.height / 2 - ref.current.getBoundingClientRect().top;
  };
  return (
    <div ref={ref} className="ruler" style={{ '--lines': `${lines}px` }}>
      <button
        key={side} // it comes out of its edge again
        type="button"
        className={`ruler-handle ruler-${side}`}
        aria-label={t('Move the ruler')}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = middle() - e.clientY;
        }}
        onPointerMove={(e) => {
          if (from.current === null) return;
          e.stopPropagation();
          move(e.clientY + from.current);
        }}
        onPointerUp={() => { from.current = null; }}
        onPointerCancel={() => { from.current = null; }}
        onKeyDown={(e) => {
          const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
          if (!step) return;
          e.preventDefault();
          e.stopPropagation();
          move(middle() + step * lines);
        }}
      />
    </div>
  );
}
