// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useState } from 'react';

const REST = 3 * 60 * 1000; // no reading for 3 minutes = the eyes had a break
const SHOWN = 60 * 1000;

// not in React state: another book must not start the count from zero
let read = 0;
let lastRead = 0;

// tells when it's time to look away from the book
// `readable` = the text of the reminder is on the screen now, only then it may go away by itself
export function useBreak(minutes, readable) {
  const [due, setDue] = useState(false);

  // called every second of real reading
  const count = useCallback((seconds) => {
    const now = Date.now();
    if (now - lastRead > REST) {
      read = 0;
      setDue(false);
    }
    lastRead = now;
    read += seconds;
    if (minutes && read >= minutes * 60) {
      read = 0;
      setDue(true);
    }
  }, [minutes]);

  useEffect(() => {
    if (!due || !readable) return;
    const timer = setTimeout(() => setDue(false), SHOWN);
    return () => clearTimeout(timer);
  }, [due, readable]);

  return { due: due && minutes > 0, count, hide: () => setDue(false) };
}
