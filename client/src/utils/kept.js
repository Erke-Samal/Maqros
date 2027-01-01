// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what a page has shown is kept until the program is closed: the way back draws it at once, new data comes after it
import { useEffect, useState } from 'react';

const pages = new Map();

export function useKept(key, first) {
  const [value, setValue] = useState(() => (pages.has(key) ? pages.get(key) : first));
  useEffect(() => {
    if (value === 'error') pages.delete(key); // a status, the next visit tries again
    else pages.set(key, value);
  }, [key, value]);
  return [value, setValue];
}

export const isKept = (key) => pages.has(key);
export const kept = (key) => pages.get(key);
export const keep = (key, value) => { pages.set(key, value); }; // for a page that is not open yet
export const forgetKept = () => pages.clear(); // another reader comes in
