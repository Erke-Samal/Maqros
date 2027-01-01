// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one file with the whole library. page = what this page keeps by itself, a Blob from utils/pageSettings.js
import { ask, sendBytes } from './client.js';

export const hasBackups = true;
// { own: [{ createdAt, sizeBytes }], due, before, damaged }: own copies of the program, before = when the library before
// a restore was put away, damaged = the library could not be read, and the reader has not said yet what to do
export const getBackups = () => ask('backups');
export const forgetDamage = () => ask('forget_damage');
// how many books had no file, null = the window was closed
export const saveBackup = (name, { books, audio }, page) => sendBytes('save_backup', page, { name, books, audio });
export const keepOwnCopy = (page) => sendBytes('keep_own_copy', page);
// copy = createdAt of an own one, without it a window of the system asks for a file. { missing, folderGone, syncOff } or null
export const restoreBackup = (page, copy = '') => sendBytes('restore_backup', page, { copy });
export const undoRestore = (page) => sendBytes('undo_restore', page);

const PART = 4 * 1024 * 1024;

// the settings that came with a restore, null = none
export async function getRestoredPage() {
  const parts = [];
  for (let from = 0; ; from += PART) {
    const part = await ask('restored_page', { from, to: from + PART });
    if (part.byteLength) parts.push(part);
    if (part.byteLength < PART) break;
  }
  return parts.length ? new Blob(parts).text() : null;
}
export const forgetRestoredPage = () => ask('forget_restored_page');
