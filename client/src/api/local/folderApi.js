// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the books as ordinary files in a folder of the reader. null = they are inside the app
import { ask, openFile } from './client.js';

export const canChooseFolder = true;
export const getBooksFolder = () => ask('books_folder');
export const chooseBooksFolder = () => ask('choose_books_folder'); // a window of the system, gives the folder
export const resetBooksFolder = () => ask('reset_books_folder');

// { on, devices, last, locked, ask, error }: how many other devices, and when the newest of their files was written
// locked = the files are under a password, ask = the folder has a password that is not known here
export const syncNow = () => ask('sync_now');
export const setSync = (on) => ask('set_sync', { on });
export const setSyncPassword = (password) => ask('set_sync_password', { password }); // null = no password any more

// something new came from another device
export function onSync(load) {
  window.addEventListener('maqros-sync', load);
  return () => window.removeEventListener('maqros-sync', load);
}

// books are copied out of a calibre library
export const chooseCalibre = () => ask('choose_calibre'); // [{ number, name, size }] or null
export const addFromCalibre = (number) => ask('add_from_calibre', { number }); // { book, added }, added = false: it was here before
export const getCalibreCover = async (number) => new Blob([await ask('calibre_cover', { number })]);

// all books of any folder are copied into the library
export const chooseFolder = () => ask('choose_folder'); // { calibre, files }: one of the two lists, or null
export const hasCopy = (number) => ask('has_copy', { number });
export const readFound = ({ number, name, size }) =>
  openFile(name.split('/').at(-1), size, (from, to) => ask('read_found', { number, from, to }));
export const addFound = (number, { title, author }) => ask('add_found', { number, title, author });

// books from other programs: "Open with", "Share". every book comes here once
export function onOpenedBooks(open, fail) {
  const take = () => ask('opened_books').then((books) => books.length && open(books), fail);
  window.addEventListener('maqros-file', take);
  take(); // the program was started by a book
  return () => window.removeEventListener('maqros-file', take);
}
export const openedCopy = (number) => ask('opened_copy', { number }); // the id of the same book in the library, or null
export const readOpened = ({ number, name, size }) => openFile(name.split('/').at(-1), size, (from, to) => ask('read_opened', { number, from, to }));
export const addOpened = (number, { title, author }) => ask('add_opened', { number, title, author });

export const getNewFiles = () => ask('new_files'); // [{ name, size }], not in the library yet
export const isNewFile = (name) => ask('is_new_file', { name }); // false = a book that was renamed or copied
export const readNewFile = ({ name, size }) =>
  openFile(name.split('/').at(-1), size, (from, to) => ask('read_new_file', { name, from, to }));
export const addFile = (name, { title, author }) => ask('add_file', { name, title, author });
