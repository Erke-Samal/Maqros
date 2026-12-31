// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef } from 'react';

const LONGEST = 30 * 60; // the reader may have fallen asleep, the place in the book must not run away

export const PACE = { least: 5, most: 180, step: 5 };

// the book moves by itself, one screen in `seconds`. what can scroll scrolls, the rest turns its pages
// place = where the book is now: a page that was turned by hand gets its whole time again
// jumps = by whole screens: electronic ink can't show a smooth movement
export function useAutoRead({ view, on, seconds, jumps, place, onEnd }) {
  const latest = useRef({});
  latest.current = { place, onEnd };

  useEffect(() => {
    if (!on) return;
    let frame;
    let last = performance.now();
    let all = 0;
    let left = seconds; // until the next page
    let part = 0; // of a pixel, the browser scrolls only by whole ones
    let seen = latest.current.place;
    let turning = false;
    let stopped = false;

    // false = there is nothing more to scroll here
    function scroll(box, passed) {
      part += (box.clientHeight / seconds) * passed;
      const whole = Math.floor(part);
      part -= whole;
      if (box.scrollOn) return box.scrolled && box.scrollOn(whole);
      if (box.scrollHeight - box.clientHeight - box.scrollTop < 2) return false;
      box.scrollTop += whole;
      return true;
    }

    async function turn(book) {
      turning = true;
      const before = book.lastLocation?.cfi;
      const box = book.renderer;
      try {
        if (book.isFixedLayout && box.scrollHeight - box.clientHeight - box.scrollTop > 4) {
          box.scrollTop += box.clientHeight * 0.9; // a zoomed page has more below
          return;
        }
        await book.next();
        if (!stopped && book.isFixedLayout && !box.isStrip) book.renderer.scrollTop = 0;
      } finally {
        turning = false;
        left = seconds;
      }
      if (!stopped && book.lastLocation?.cfi === before) latest.current.onEnd();
    }

    function step(now) {
      const passed = Math.min((now - last) / 1000, 0.5); // a hidden window stands still
      last = now;
      all += passed;
      if (all > LONGEST) return latest.current.onEnd();
      if (latest.current.place !== seen) {
        seen = latest.current.place;
        left = seconds;
      }
      const book = view.current;
      if (book?.renderer && !turning && (jumps || !scroll(book.renderer, passed))) {
        left -= passed;
        if (left <= 0) turn(book).catch(() => latest.current.onEnd());
      }
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, [view, on, seconds, jumps]);
}
