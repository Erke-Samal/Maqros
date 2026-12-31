// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a book that is held, or pressed with the right button of the mouse, opens its menu instead of itself
import { useEffect, useRef } from 'react';

const HOLD = 450; // ms
const MOVED = 10; // px, then it is a scroll

const bookOf = (target) => (target.closest?.('button, input, select') ? null : target.closest?.('[data-book]')?.dataset.book ?? null);

// onHold(id) opens the menu and says true, or does nothing. gives what the element around the books needs
export default function useHold(onHold) {
  const now = useRef({ timer: 0, from: null, held: false });
  useEffect(() => {
    const press = now.current;
    return () => clearTimeout(press.timer);
  }, []);
  const stop = () => {
    clearTimeout(now.current.timer);
    now.current.from = null;
  };
  return {
    onPointerDown: (e) => {
      stop();
      now.current.held = false;
      const id = e.isPrimary && e.button === 0 && !e.ctrlKey ? bookOf(e.target) : null;
      if (id === null) return;
      now.current.from = { x: e.clientX, y: e.clientY };
      now.current.timer = setTimeout(() => {
        now.current.from = null;
        now.current.held = onHold(id);
      }, HOLD);
    },
    onPointerMove: (e) => {
      const { from } = now.current;
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > MOVED) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    // the finger goes up after the menu is there: this is not a press on the book
    onClickCapture: (e) => {
      if (!now.current.held) return;
      now.current.held = false;
      if (!e.target.closest('[data-book]')) return;
      e.preventDefault();
      e.stopPropagation();
    },
    // the right button, the menu key, and Android, where a long press comes as this too
    onContextMenu: (e) => {
      const id = bookOf(e.target);
      if (id === null) return;
      stop();
      if (now.current.held) return e.preventDefault();
      if (!onHold(id)) return;
      e.preventDefault();
      now.current.held = e.nativeEvent.pointerType === 'touch';
    },
  };
}
