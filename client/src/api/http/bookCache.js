// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the last opened books stay on this device, so the second time a book opens without downloading.
// every user has an own "box" in the Cache Storage of the browser. it exists only on https and localhost
const KEEP = 5;
const PREFIX = 'books-';
export const hasCache = 'caches' in window;

// addresses of the kept books, last opened first
function readList(box) {
  try {
    return JSON.parse(localStorage.getItem(box)) ?? [];
  } catch {
    return [];
  }
}

function moveToTop(box, url) {
  const list = [url, ...readList(box).filter((other) => other !== url)].slice(0, KEEP);
  localStorage.setItem(box, JSON.stringify(list));
  return list;
}

export async function findBook(userId, url) {
  if (!hasCache) return null;
  const box = PREFIX + userId;
  const saved = await caches.match(url, { cacheName: box }).catch(() => null);
  if (!saved) return null;
  moveToTop(box, url);
  return saved.blob();
}

export async function keepBook(userId, url, blob) {
  if (!hasCache) return;
  const box = PREFIX + userId;
  try {
    const cache = await caches.open(box);
    const list = moveToTop(box, url);
    for (const { url: old } of await cache.keys()) {
      if (!list.some((kept) => old.endsWith(kept))) await cache.delete(old);
    }
    await cache.put(url, new Response(blob));
  } catch {
    // no space on the disk: the book is simply downloaded next time
  }
}

// the book was deleted from the library
export async function forgetBook(id) {
  if (!hasCache) return;
  for (const box of await caches.keys().catch(() => [])) {
    const cache = await caches.open(box);
    for (const { url } of await cache.keys()) if (url.includes(`/api/ebooks/${id}/file`)) await cache.delete(url);
  }
}

// books are private: after logout nothing stays here, and a new user removes the books of the old one
export async function clearBooks(exceptUserId) {
  if (!hasCache) return;
  for (const box of await caches.keys().catch(() => [])) {
    if (!box.startsWith(PREFIX) || box === PREFIX + exceptUserId) continue;
    localStorage.removeItem(box);
    await caches.delete(box);
  }
}
