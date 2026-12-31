// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
const ACTIONS = ['keydown', 'pointerdown', 'pointerup', 'pointermove', 'wheel', 'touchmove'];

// listener is called when the reader does anything with the open book, or its page is turned. gives a function that ends it
export function onAction(listener) {
  // the book is inside iframes and their events don't come out, so I listen in every chapter too
  // both events come from <foliate-view> and don't bubble, but window still sees them with capture
  const onLoad = (e) => {
    for (const name of ACTIONS) e.detail?.doc?.addEventListener(name, listener, { passive: true });
  };
  for (const name of ACTIONS) window.addEventListener(name, listener, { passive: true });
  window.addEventListener('relocate', listener, true);
  window.addEventListener('load', onLoad, true);
  // the first chapter was loaded before this call
  const open = () => [...document.querySelectorAll('foliate-view')].flatMap((view) => view.renderer?.getContents() ?? []);
  for (const { doc } of open()) onLoad({ detail: { doc } });

  return () => {
    for (const name of ACTIONS) window.removeEventListener(name, listener);
    window.removeEventListener('relocate', listener, true);
    window.removeEventListener('load', onLoad, true);
    for (const { doc } of open()) for (const name of ACTIONS) doc?.removeEventListener(name, listener);
  };
}
