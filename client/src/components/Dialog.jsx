// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef } from 'react';
import useBack from '../utils/useBack.js';
import { isStill } from '../utils/moves.js';
import { unfold } from '../utils/unfold.js';
import useLeave from '../utils/useLeave.js';

// browser <dialog>: Esc, focus and the dark background already work
export default function Dialog({ title, onClose, className = '', children }) {
  const ref = useRef(null);
  useBack(true, onClose);
  useLeave(ref);
  useEffect(() => {
    const dialog = ref.current;
    const before = document.activeElement;
    if (!dialog.open) {
      dialog.showModal();
      unfold(dialog, isStill());
    }
    return () => {
      dialog.close();
      if (before?.isConnected) before.focus({ preventScroll: true }); // the browser does it only for a dialog that is still on the page
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault(); // React removes the dialog itself
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()} // click outside
    >
      <div className="dialog-body">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
