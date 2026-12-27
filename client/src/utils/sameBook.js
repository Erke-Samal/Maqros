// SPDX-License-Identifier: AGPL-3.0-or-later
// is this found book the one of the reader? nobody looks at the answers for many books, so a doubt means no
const words = (text) => (text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// "Wells, H. G." and "Herbert George Wells" have one long word in common
export function isSameBook(book, found) {
  const title = words(book.title).join(' ');
  if (!title || title !== words(found.title).join(' ')) return false;
  const names = words(found.author).filter((word) => word.length > 2);
  return words(book.author).some((word) => names.includes(word));
}
