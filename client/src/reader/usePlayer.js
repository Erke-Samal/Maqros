// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef } from 'react';
import { hidePlayer, onPlayer, showPlayer } from '#api/platform.js';

let current = null; // two books can be open, the buttons belong to the one that has spoken last

// reading aloud on the lock screen, in the panel of the system and on headphones
// act gets 'play', 'pause', 'toggle', 'next', 'previous' or 'stop'
export function usePlayer({ on, playing, book, act }) {
  const latest = useRef(act);
  latest.current = act;
  const me = useRef({}).current;

  useEffect(() => {
    if (!on) return;
    const stop = onPlayer((what) => current === me && latest.current(what));
    return () => {
      stop();
      if (current !== me) return;
      current = null;
      hidePlayer();
    };
  }, [on, me]);

  const { id, title, author } = book ?? {};
  useEffect(() => {
    if (!on || !id) return;
    if (playing || !current) current = me;
    if (current === me) showPlayer({ id, title, author: author ?? '', playing });
  }, [on, playing, id, title, author, me]);
}
