// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef } from 'react';
import { addReadingTime } from '#api/statsApi.js';

const IDLE = 2 * 60 * 1000; // nothing pressed for 2 minutes = the reader went away
const SEND_EVERY = 30 * 1000;
const ACTIONS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchmove'];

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

    // the book is inside iframes and their events don't come out, so I listen in every chapter too
    // both events come from <foliate-view> and don't bubble, but window still sees them with capture
    const onLoad = (e) => {
      for (const name of ACTIONS) e.detail?.doc?.addEventListener(name, active, { passive: true });
    };
    const onHide = () => document.hidden && send();

    for (const name of ACTIONS) window.addEventListener(name, active, { passive: true });
    window.addEventListener('relocate', active, true);
    window.addEventListener('load', onLoad, true);
    window.addEventListener('pagehide', send);
    document.addEventListener('visibilitychange', onHide);
    // the first chapter was loaded before `ready`
    for (const view of document.querySelectorAll('foliate-view')) for (const { doc } of view.renderer?.getContents() ?? []) onLoad({ detail: { doc } });
    const ticker = setInterval(tick, 1000);
    const sender = setInterval(send, SEND_EVERY);

    return () => {
      clearInterval(ticker);
      clearInterval(sender);
      for (const name of ACTIONS) window.removeEventListener(name, active);
      window.removeEventListener('relocate', active, true);
      window.removeEventListener('load', onLoad, true);
      window.removeEventListener('pagehide', send);
      document.removeEventListener('visibilitychange', onHide);
      send();
    };
  }, [ebookId, ready]);
}
