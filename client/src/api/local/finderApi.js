// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// covers and descriptions from sites about books. only a title and an author go there
import { ask } from './client.js';

export const canFind = true;
// source = a key of SOURCES. [{ id, source, title, author, year, language, genres, about, hasMore, hasCover, like }]
export const findDetails = (source, title, author) => ask('find_details', { source, title, author: author ?? '' });
export const foundAbout = (id) => ask('found_about', { id }); // the whole description or null
export const foundCover = async (id, small) => new Blob([await ask('found_cover', { id, small })]);
