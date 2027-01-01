// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
export const ROW = 2; // px, the grid of cards has such thin rows

// how many thin rows a card takes together with the space under it.
// so every card is as tall as its text, and the next one stands right below
export const cardRows = (height, gap) => (height ? Math.ceil((height + gap) / ROW) : 1);
