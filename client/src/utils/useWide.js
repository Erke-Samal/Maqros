// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useSyncExternalStore } from 'react';

export function useMedia(query) {
  const watch = useCallback((onChange) => {
    const list = window.matchMedia(query);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, [query]);
  return useSyncExternalStore(watch, () => window.matchMedia(query).matches);
}

// the same width as in index.css
export const usePhone = () => useMedia('(max-width: 800px)');
// here the windows are sheets at the bottom
export const useSheet = () => useMedia('(max-width: 600px)');
