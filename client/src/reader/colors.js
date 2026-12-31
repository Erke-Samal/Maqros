// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the same names are in core/src/notes.rs. the server of the web page knows only the first four
export const COLORS = {
  yellow: '#f5c211', green: '#2ec27e', blue: '#3584e4', pink: '#e6569c',
  orange: '#f2811d', purple: '#9a5bd6', red: '#e5383b', teal: '#12b0bd', brown: '#a0693c', gray: '#8a919c',
};

export const colorOf = (note) => COLORS[note.color] ?? COLORS.yellow;

// the color of the last mark: H marks the next text with it
export const lastColor = () => (COLORS[localStorage.getItem('last-color')] ? localStorage.getItem('last-color') : 'yellow');
export const rememberColor = (color) => localStorage.setItem('last-color', color);
// '' = a marker, else 'line', 'wave' or 'strike'
export const lastStyle = () => ['line', 'wave', 'strike'].find((style) => style === localStorage.getItem('last-style')) ?? '';
export const rememberStyle = (style) => localStorage.setItem('last-style', style);

export const SEARCH_COLOR = '#ff7800'; // found words

// what stands behind a colored place: a question for the review, my words, or only the color
export const kindOf = (note) => (note.question ? 'card' : note.text ? 'comment' : 'plain');
