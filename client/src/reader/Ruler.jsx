// SPDX-License-Identifier: AGPL-3.0-or-later
import { useRef } from 'react';
import { t } from '../i18n/index.js';

// only a few lines are bright. a mouse leads the ruler, a finger holds the handle at its side: the page stays where it is
export default function Ruler({ ref, lines }) {
  const from = useRef(null);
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
        type="button"
        className="ruler-handle"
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
