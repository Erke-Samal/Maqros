// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the site keeps the books on the server, only the app can keep them in a folder
export const canChooseFolder = false;
export const getBooksFolder = async () => null;
export const chooseBooksFolder = async () => null;
export const resetBooksFolder = async () => {};
export const syncNow = async () => null;
export const setSync = async () => null;
export const setSyncPassword = async () => null;
export const onSync = () => () => {};
export const chooseCalibre = async () => null;
export const addFromCalibre = async () => null;
export const getCalibreCover = async () => null;
export const chooseFolder = async () => null;
export const hasCopy = async () => false;
export const readFound = async () => null;
export const addFound = async () => null;
export const onOpenedBooks = () => () => {};
export const openedCopy = async () => null;
export const readOpened = async () => null;
export const addOpened = async () => null;
export const getNewFiles = async () => [];
export const isNewFile = async () => false;
export const readNewFile = async () => null;
export const addFile = async () => null;
