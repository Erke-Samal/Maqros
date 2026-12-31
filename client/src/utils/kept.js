// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what a page has shown is kept until the program is closed: the way back draws it at once, new data comes after it
import { useEffect, useState } from 'react';

const kept = new Map();

export function useKept(key, first) {
  const [value, setValue] = useState(() => (kept.has(key) ? kept.get(key) : first));
  useEffect(() => {
    if (value === 'error') kept.delete(key); // a status, the next visit tries again
    else kept.set(key, value);
  }, [key, value]);
  return [value, setValue];
}

export const isKept = (key) => kept.has(key);
export const keep = (key, value) => { kept.set(key, value); }; // for a page that is not open yet
export const forgetKept = () => kept.clear(); // another reader comes in
