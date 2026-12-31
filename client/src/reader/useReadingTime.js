// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef } from 'react';
import { addReadingTime } from '#api/statsApi.js';
import { onAction } from './actions.js';

const IDLE = 2 * 60 * 1000; // nothing pressed for 2 minutes = the reader went away
const SEND_EVERY = 30 * 1000;

// counts the seconds of real reading: the tab is visible and somebody is turning pages
// onRead(seconds) is called every second of it
export function useReadingTime(ebookId, ready, onRead) {
  const latest = useRef(onRead);
  latest.current = onRead;

  useEffect(() => {
    if (!ready) return;
    let seconds = 0;
    let lastAction = Date.now();
    let lastTick = Date.now();
    const active = () => { lastAction = Date.now(); };

    function tick() {
      const now = Date.now();
      // max 2: after sleep of the laptop one tick could be an hour long
      if (!document.hidden && now - lastAction < IDLE) {
        const passed = Math.min((now - lastTick) / 1000, 2);
        seconds += passed;
        latest.current?.(passed);
      }
      lastTick = now;
    }

    function send() {
      const whole = Math.min(Math.floor(seconds), 120); // the server takes up to 120 at once
      if (whole < 1) return;
      seconds -= whole;
      // no message for the reader: the statistics are not worth interrupting. next time I try again
      addReadingTime(ebookId, whole).catch(() => { seconds += whole; });
    }

    const onHide = () => document.hidden && send();

    const stop = onAction(active);
    window.addEventListener('pagehide', send);
    document.addEventListener('visibilitychange', onHide);
    const ticker = setInterval(tick, 1000);
    const sender = setInterval(send, SEND_EVERY);

    return () => {
      clearInterval(ticker);
      clearInterval(sender);
      stop();
      window.removeEventListener('pagehide', send);
      document.removeEventListener('visibilitychange', onHide);
      send();
    };
  }, [ebookId, ready]);
}
