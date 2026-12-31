// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useRef, useState } from 'react';

// true when the mouse doesn't move for 2 seconds. used in focus mode to hide the cursor
// onMove is also called from the pages of the book, they are iframes and window doesn't hear them
export function useIdle(active, ms = 2000) {
  const [idle, setIdle] = useState(false);
  const timer = useRef();
  const last = useRef('');

  const onMove = useCallback((e) => {
    const at = `${e.screenX} ${e.screenY}`;
    if (at === last.current) return; // the page moved under the mouse, not the mouse
    last.current = at;
    setIdle(false);
    clearTimeout(timer.current);
    if (active) timer.current = setTimeout(() => setIdle(true), ms);
  }, [active, ms]);

  useEffect(() => {
    if (!active) return;
    timer.current = setTimeout(() => setIdle(true), ms);
    window.addEventListener('pointermove', onMove);
    return () => {
      window.removeEventListener('pointermove', onMove);
      clearTimeout(timer.current);
      setIdle(false);
    };
  }, [active, ms, onMove]);

  return [idle, onMove];
}
