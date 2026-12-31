// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { paintLayer } from '../utils/aurora.js';
import { SKIES, skyNow, skyShare } from '../utils/sky.js';

const FADE = 4000; // ms, the same as in index.css

// painted once: after a book the same pictures come back
const painted = new Map();
function layersOf(sky, dark) {
  const key = `${sky} ${dark}`;
  if (!painted.has(key)) {
    painted.set(key, SKIES[sky].map((color, layer) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 400 });
      paintLayer(canvas, { color, layer, share: skyShare(sky, dark) });
      return canvas;
    }));
  }
  return painted.get(key);
}

function Sky({ sky, dark }) {
  const box = useRef(null);
  useLayoutEffect(() => box.current.replaceChildren(...layersOf(sky, dark)), [sky, dark]);
  return <div className="sky" ref={box} />;
}

// three slow clouds behind the pages. onSky = the time of the day has changed
export default function LivingSky({ dark, onSky }) {
  const [skies, setSkies] = useState(() => [skyNow()]); // the last one is now, the one before it is still seen under it
  const [asleep, setAsleep] = useState(document.hidden);
  const now = skies.at(-1);

  useEffect(() => {
    const look = () => {
      setAsleep(document.hidden);
      const next = skyNow();
      if (next !== now) setSkies([now, next]);
    };
    const timer = setInterval(look, 60000);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [now]);

  const latest = useRef(onSky);
  useEffect(() => {
    latest.current = onSky;
  });
  useEffect(() => {
    if (skies.length < 2) return;
    latest.current();
    const timer = setTimeout(() => {
      for (const kind of [true, false]) painted.delete(`${skies[0]} ${kind}`);
      setSkies([now]);
    }, FADE + 200);
    return () => clearTimeout(timer);
  }, [skies, now]);

  return <div className={`skies${asleep ? ' asleep' : ''}`} aria-hidden="true">{skies.map((sky) => <Sky key={sky} sky={sky} dark={dark} />)}</div>;
}
