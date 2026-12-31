// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useLayoutEffect } from 'react';
import { fadeOut, isStill } from './moves.js';
import { unfold } from './unfold.js';

// when React removes the element, it fades away and does not just disappear. grows = it comes out of the pressed button
export default function useLeave(ref, grows = false) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (grows) unfold(element, isStill());
    return () => fadeOut(element);
  }, [ref, grows]);
}
