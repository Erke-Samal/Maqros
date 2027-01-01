// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a page that hears "Back" while it is still on the screen. the WebView of Android calls the listeners in the order they came,
// capture or not, and the router changes the page between two of them. so this one is there before the router
const pages = new Set();
window.addEventListener('popstate', () => pages.forEach((listener) => listener()), true);

export function beforeBack(listener) {
  pages.add(listener);
  return () => pages.delete(listener);
}
