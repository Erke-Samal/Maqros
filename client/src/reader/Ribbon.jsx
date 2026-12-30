// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect, useRef } from 'react';
import { isStill } from '../utils/moves.js';

// the bookmark on the page. it rolls down, and rolls up again when it is taken away
export default function Ribbon() {
  const box = useRef(null);
  useLayoutEffect(() => {
    const ribbon = box.current;
    const stage = ribbon.parentElement;
    return () => {
      if (isStill() || !stage.isConnected) return;
      const copy = ribbon.cloneNode();
      copy.classList.add('ghost');
      stage.append(copy);
      const done = () => copy.remove();
      copy.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(1.12)', offset: 0.25 }, { transform: 'scaleY(0)' }], { duration: 300, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'forwards' }).finished.then(done, done);
    };
  }, []);
  return <span ref={box} className="ribbon" aria-hidden="true" />;
}
