// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// "back" is the page where I was, with its shelf, filter and scroll. only a page opened by a link has nothing before it
export const hasBefore = () => (window.history.state?.idx ?? 0) > 0; // the router counts the pages of this window

let library = '/library'; // the shelf that was open last
export const rememberPage = ({ pathname, search }) => {
  if (pathname.startsWith('/library')) library = pathname + search;
};
export const lastLibrary = () => library;
