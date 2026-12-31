// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useLayoutEffect, useRef } from 'react';
import { goBack, isStill } from '../utils/moves.js';

// the bookmark on the page. it is short, to stay in the empty edge above the text. one that has just been put falls
// a little lower and pulls itself up. it rolls up when it is taken away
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
      goBack(copy)?.finished.catch(() => {}).finally(() => copy.remove()) ?? copy.remove();
    };
  }, [added]);
  return <span ref={box} className="ribbon" aria-hidden="true" />;
}
