// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// opds catalogs that the reader has added. links are numbers: the page never sees or names an address.
// hosts = other sites that the reader has allowed. an answer 403 with fields.host asks for one more
import { convertFileSrc } from '@tauri-apps/api/core';
import { ask, openFile } from './client.js';

export const hasCatalogs = true;
export const getCatalogs = () => ask('catalogs');
export const addCatalog = ({ url, user, password }, hosts) => ask('add_catalog', { url, user, password, hosts });
export const deleteCatalog = (id) => ask('delete_catalog', { id });
export const openCatalog = (id, link, hosts) => ask('open_catalog', { id, link, hosts }); // { title, next, search, entries }
export const searchCatalog = (id, link, text, hosts) => ask('search_catalog', { id, link, text, hosts });
// free books. library = gutenberg, wikisource-ru, -en, -mul. it is an id for downloadBook too
export const searchFree = (library, text) => ask('search_free', { library, text }); // { entries, meant }
export const catalogCover = (link) => convertFileSrc(`catalog-${link}`, 'cover');

export const downloadBook = (id, link, hosts) => ask('download_book', { id, link, hosts }); // { number, name, size }
export const readDownload = ({ number, name, size }) => openFile(name, size, (from, to) => ask('read_download', { number, from, to }));
export const addDownload = ({ number, name }, { title, author }) => ask('add_download', { number, name, title, author });
