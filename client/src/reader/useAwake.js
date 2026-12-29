// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect } from 'react';
import { keepAwake } from '#api/platform.js';
import { onAction } from './actions.js';

const AWAY = 10 * 60 * 1000; // nothing pressed and no page turned: the book was put aside, the screen may go out

export function useAwake(on) {
  useEffect(() => {
    if (!on) return;
    let timer;
    const active = () => {
      keepAwake(true);
      clearTimeout(timer);
      timer = setTimeout(() => keepAwake(false), AWAY);
    };
    const onShow = () => !document.hidden && active();
    active();
    const stop = onAction(active);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onShow);
      clearTimeout(timer);
      keepAwake(false);
    };
  }, [on]);
}
