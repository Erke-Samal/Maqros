// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useState } from 'react';
import { paperNow } from './habits.js';

// "auto" -> light, sepia or dark by the clock. it is checked every minute while the book is open
export function useAutoPaper(paper, habits) {
  const [, setMinute] = useState(0);
  useEffect(() => {
    if (paper !== 'auto') return;
    const timer = setInterval(() => setMinute((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, [paper]);
  return paper === 'auto' ? paperNow(habits) : paper;
}
