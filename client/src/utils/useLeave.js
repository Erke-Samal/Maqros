// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect } from 'react';
import { fadeOut } from './moves.js';

// when React removes the element, it fades away and does not just disappear
export default function useLeave(ref) {
  useLayoutEffect(() => {
    const element = ref.current;
    return () => fadeOut(element);
  }, [ref]);
}
