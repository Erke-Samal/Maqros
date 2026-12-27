// SPDX-License-Identifier: AGPL-3.0-or-later
// light / dark: what the user picked last time, otherwise like the system. the colors are in index.css
export function getMode() {
  const saved = localStorage.getItem('mode');
  if (saved) return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyMode(mode) {
  document.documentElement.dataset.mode = mode;
}
