// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// files of the reader that stay on this device: fonts, the picture behind the pages. in the database of the browser
const STORE = 'files';

export const finished = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

// every record has a field `key`
export async function withStore(name, mode, work) {
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { keyPath: 'key' });
  const db = await finished(opening);
  try {
    const transaction = db.transaction(STORE, mode);
    const saved = new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
    const result = await work(transaction.objectStore(STORE));
    await saved;
    return result;
  } finally {
    db.close();
  }
}
