// SPDX-License-Identifier: AGPL-3.0-or-later
// covers and descriptions from openlibrary.org. only a title and an author go there
import { ask } from './client.js';

export const canFind = true;
export const findDetails = (title, author) => ask('find_details', { title, author }); // [{ work, title, author, year, genres, cover }]
export const foundAbout = (work) => ask('found_about', { work }); // the description or null
export const foundCovers = (work) => ask('found_covers', { work }); // numbers of the covers of its editions
export const foundCover = async (number) => new Blob([await ask('found_cover', { number })]); // it can take a minute
