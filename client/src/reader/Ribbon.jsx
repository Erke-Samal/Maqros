// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect, useRef } from 'react';
import { isStill } from '../utils/moves.js';

// the bookmark on the page. it is short, to stay in the empty edge above the text. one that has just been put falls long and
// over the buttons, to be seen, and then pulls itself up. it rolls up when it is taken away
export default function Ribbon({ added }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    const ribbon = box.current;
    const stage = ribbon.parentElement;
    ribbon.classList.toggle('falls', added.current);
    added.current = false;
    return () => {
      if (isStill() || !stage.isConnected) return;
      const copy = ribbon.cloneNode();
      copy.classList.remove('falls');
      copy.classList.add('ghost');
      stage.append(copy);
      const done = () => copy.remove();
      copy.animate([{}, { height: '34px', offset: 0.25 }, { height: 0 }], { duration: 300, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'forwards' }).finished.then(done, done);
    };
  }, [added]);
  return <span ref={box} className="ribbon" aria-hidden="true" />;
}
