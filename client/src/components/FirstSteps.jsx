// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the first start: a short setup, then a short lesson. both can be called again from the settings
import { lazy, Suspense, useState } from 'react';

const Guide = lazy(() => import('./Guide.jsx')); // almost nobody needs its code

const KEY = 'first-steps'; // 'lesson' = the setup is done, 'done' = both. a program closed in the middle goes on from there
const NEXT = { setup: 'lesson', lesson: 'done' };

function firstPart() {
  const saved = localStorage.getItem(KEY) ?? 'setup';
  return NEXT[saved] ? saved : null;
}

// asked = 'setup' or 'lesson' when the reader called it, onEnd = that one is closed
export default function FirstSteps({ asked, onEnd, ...forLook }) {
  const [first, setFirst] = useState(firstPart);
  const part = asked ?? first;
  if (!part) return null;
  const end = () => {
    if (asked) return onEnd();
    localStorage.setItem(KEY, NEXT[first]);
    setFirst(firstPart());
  };
  return <Suspense><Guide key={part} part={part} again={Boolean(asked)} onEnd={end} {...forLook} /></Suspense>;
}
