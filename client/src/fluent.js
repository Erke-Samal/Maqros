// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the look of Windows 11: the usual colors of its programs, the shapes are in fluent.css. bg = the sheet of the page
export const FLUENT = {
  light: { bg: '#f9f9f9', text: '#1b1b1b', accent: '#005fb8' },
  dark: { bg: '#272727', text: '#ffffff', accent: '#60cdff' },
};

export const fluentTheme = (dark) => ({ id: 'fluent', label: 'Like Windows', ...FLUENT[dark ? 'dark' : 'light'], r: 5, big: 8, glass: 0, serif: false });
