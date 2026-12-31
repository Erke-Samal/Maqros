// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// Android gives a tap to the nearest link when the finger has missed it a bit. good for small buttons, but a book
// must not open from the shelf under it. pointerdown has the wrong element too, but the true place of the finger
let touched = null;

export function rememberTouch(e) {
  touched = e.pointerType === 'touch' ? document.elementFromPoint(e.clientX, e.clientY) : null;
}

// for a click on a link: the finger was not on it. asked once, a click from the keyboard comes without a touch
export function hasMissed(link) {
  const from = touched;
  touched = null;
  return Boolean(from && !link.contains(from));
}
