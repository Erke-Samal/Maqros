// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef } from 'react';
import { onBack } from '#api/platform.js';
import { listenToSheets } from './sheets.js';

const opened = []; // the last one closes first
const closeLast = () => opened.at(-1)?.();

// while something is open, the Back button of a phone closes it and stays on the page. a sheet is also closed by sliding it down
export default function useBack(isOpen, close) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!isOpen) return;
    const one = () => latest.current();
    opened.push(one);
    const stop = onBack(one);
    const deaf = listenToSheets(closeLast);
    return () => {
      opened.splice(opened.indexOf(one), 1);
      stop();
      deaf();
    };
  }, [isOpen]);
}
