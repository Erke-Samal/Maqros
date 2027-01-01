// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
const EDGE = 56; // px, the mouse is so near to the upper or lower edge: the bars come

// what the bars become when the mouse moves. true = a click has called them, 'edge' = the mouse has, they go away with it.
// far = px to the nearest edge, onPanel = the mouse is over the side panel: the upper bar would cover its tabs
export function barsAfter(bars, { far, onPanel }) {
  if (bars === true) return true;
  if (onPanel) return false;
  if (far < EDGE) return 'edge';
  return far > EDGE * 2 ? false : bars;
}
