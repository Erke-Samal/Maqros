// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// not canvas.toBlob: Chrome does it only when the page has nothing else to do, on a phone that took six seconds instead of 0.07
export function pngOf(canvas) {
  const [, letters] = canvas.toDataURL('image/png').split(',');
  return new Blob([Uint8Array.from(atob(letters), (one) => one.charCodeAt(0))], { type: 'image/png' });
}
