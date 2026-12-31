// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the book is open here, but on another device I have read further. gives that place: { position, progress } or null
import { useCallback, useEffect, useRef, useState } from 'react';
import { onSync } from '#api/folderApi.js';
import { getEbook } from '#api/libraryApi.js';

// place = where I am now, isMine(position) = it was saved by this window
export function useFurther(ebookId, place, isMine) {
  const [found, setFound] = useState(null);
  const latest = useRef({});
  latest.current = { place, isMine };
  const seen = useRef(new Set()); // hidden by the reader, not shown again

  const hide = useCallback(() => {
    setFound((old) => {
      if (old) seen.current.add(old.position);
      return null;
    });
  }, []);

  useEffect(() => {
    let closed = false;
    setFound(null);
    seen.current = new Set();
    const isNews = ({ position }) => position && !latest.current.isMine(position) && !seen.current.has(position);
    async function check() {
      if (!latest.current.place) return; // the book is not on the screen yet
      const { position, progress } = await getEbook(ebookId);
      if (!closed && isNews({ position })) setFound({ position, progress });
    }
    const load = () => check().catch(() => {}); // no internet, the next time then
    const onVisible = () => !document.hidden && load(); // the site has no signal from other devices
    const stop = onSync(load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      closed = true;
      stop();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ebookId]);

  const further = found && place && found.progress > place.fraction + 0.002 ? found : null;
  return { further, hide };
}
