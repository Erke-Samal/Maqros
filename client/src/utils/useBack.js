// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef } from 'react';
import { onBack } from '#api/platform.js';

// while something is open, the Back button of a phone closes it and stays on the page
export default function useBack(isOpen, close) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => (isOpen ? onBack(() => latest.current()) : undefined), [isOpen]);
}
