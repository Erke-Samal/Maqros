// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useState } from 'react';
import { lightOf, paintLight } from './pageLight.js';

// null = plain paper, or the light is not painted yet
export function usePageLight(on, paper, theme) {
  const key = useMemo(() => (on ? JSON.stringify(lightOf(paper, theme)) : ''), [on, paper, theme]);
  const [light, setLight] = useState(null);
  useEffect(() => {
    if (!key) return setLight(null);
    let gone = false;
    let made;
    paintLight(JSON.parse(key)).then((one) => {
      made = one.url;
      if (gone) URL.revokeObjectURL(made);
      else setLight(one);
    }, () => {});
    return () => {
      gone = true;
      if (made) setTimeout(() => URL.revokeObjectURL(made), 1000); // the page may still show it
    };
  }, [key]);
  return key ? light : null;
}
