// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect } from 'react';
import { watchGlass } from '../utils/glass.js';

// the edge of a glass panel bends the light behind it, see [data-glass] in index.css. it is drawn once and stands still
export default function GlassLens() {
  useEffect(watchGlass, []);
  return (
    <svg className="glass-lens" width="0" height="0" aria-hidden="true">
      <filter id="lens" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.011 0.017" numOctaves="1" seed="4" result="waves" />
        <feDisplacementMap in="SourceGraphic" in2="waves" scale="22" xChannelSelector="R" yChannelSelector="G" result="bent" />
        {/* what was bent out of the edge leaves a hole: the straight light is seen there */}
        <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="bent" /></feMerge>
      </filter>
    </svg>
  );
}
