// SPDX-License-Identifier: AGPL-3.0-or-later
// the same names are in the CHECK of the notes table
export const COLORS = { yellow: '#f5c211', green: '#2ec27e', blue: '#3584e4', pink: '#e6569c' };

export const colorOf = (note) => COLORS[note.color] ?? COLORS.yellow;

// the color of the last mark: H marks the next text with it
export const lastColor = () => (COLORS[localStorage.getItem('last-color')] ? localStorage.getItem('last-color') : 'yellow');
export const rememberColor = (color) => localStorage.setItem('last-color', color);

export const SEARCH_COLOR = '#ff7800'; // found words

// what stands behind a colored place: a question for the review, my words, or only the color
export const kindOf = (note) => (note.question ? 'card' : note.text ? 'comment' : 'plain');
