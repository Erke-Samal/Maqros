// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// search in the text of all books, see core/src/search.rs
import { ask } from './client.js';

export const canSearchText = true;

export const booksToIndex = () => ask('books_to_index'); // ids
export const indexBook = (id, { lang, sections }) => ask('index_book', { id, lang, sections });

// [{ bookId, count, hits: [{ section, marks, excerpt: [{ text, found }] }] }], the best books first
export const findInBooks = (text, { bookId = null, limit = 3 } = {}) => ask('find_in_books', { text, bookId, limit });
