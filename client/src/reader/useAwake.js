// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { keepAwake } from '#api/platform.js';
import { onAction } from './actions.js';

export const AWAY = 10; // minutes. nothing pressed and no page turned: the book was put aside, the screen may go out
const LONGER = 60; // minutes, when the reader asks for it
const WARNING = 30; // seconds before the end

// minutes = how long the screen stays on without the reader, 0 = until the book is closed.
// gives { left, stay }: the seconds that are left, null = nobody has to know yet. stay(true) = an hour without questions
export function useAwake(on, minutes = AWAY) {
  const [left, setLeft] = useState(null);
  const again = useRef(() => {});
  useEffect(() => {
    if (!on) return;
    let timer;
    let count;
    let wait = minutes;
    const stop = () => {
      clearTimeout(timer);
      clearInterval(count);
      setLeft(null);
    };
    const warn = () => {
      const end = Date.now() + WARNING * 1000;
      setLeft(WARNING);
      count = setInterval(() => {
        const rest = Math.ceil((end - Date.now()) / 1000);
        if (rest > 0) return setLeft(rest);
        stop();
        keepAwake(false);
      }, 1000);
    };
    const active = (e) => {
      if (e?.target?.closest?.('.awake-note')) return; // its buttons answer themselves
      keepAwake(true);
      stop();
      if (wait) timer = setTimeout(warn, wait * 60 * 1000 - WARNING * 1000);
    };
    again.current = (long) => {
      if (long) wait = Math.max(wait, LONGER);
      active();
    };
    const onShow = () => !document.hidden && active();
    active();
    const end = onAction(active);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      end();
      document.removeEventListener('visibilitychange', onShow);
      stop();
      keepAwake(false);
    };
  }, [on, minutes]);
  return { left, stay: (long) => again.current(long) };
}
