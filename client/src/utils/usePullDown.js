// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { hasBefore } from './goBack.js';
import { pullDown } from './lowerPage.js';

// a ref for a page with "Back", or for its upper bar: a finger that goes down from there closes the page
export default function usePullDown() {
  const navigate = useNavigate();
  const latest = useRef(navigate);
  useEffect(() => {
    latest.current = navigate;
  });
  return useCallback((handle) => handle ? pullDown(handle, (link) => (hasBefore() ? latest.current(-1) : latest.current(link.pathname + link.search))) : undefined, []);
}
