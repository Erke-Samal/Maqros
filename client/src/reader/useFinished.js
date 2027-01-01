// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the mark “finished” of the open book. the reader puts it, on the last page the program only asks
import { useEffect, useRef, useState } from 'react';
import { updateEbook } from '#api/libraryApi.js';
import { isReached } from '../utils/reading.js';

export function useFinished(ebook, place, { onError, onDone }) {
  const [finished, setFinished] = useState(false);
  const [isEnd, setIsEnd] = useState(false); // the last page was just reached and is still open
  const [refused, setRefused] = useState(false); // not asked again until the book is opened the next time
  const before = useRef(null);

  useEffect(() => { setFinished(Boolean(ebook?.finished)); }, [ebook]);
  useEffect(() => {
    if (!place) return;
    if (!place.isLast) setIsEnd(false);
    else if (isReached(before.current, place)) setIsEnd(true);
    before.current = place;
  }, [place]);

  async function change(on) {
    try {
      const saved = await updateEbook(ebook.id, { finished: on });
      setFinished(saved.finished);
      onDone(saved.finished);
    } catch (err) {
      onError(err);
    }
  }

  return { finished, asks: isEnd && !finished && !refused, change, refuse: () => setRefused(true) };
}
