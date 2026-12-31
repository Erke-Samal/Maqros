// SPDX-License-Identifier: AGPL-3.0-or-later
// is this found book the one of the reader? nobody looks at the answers for many books, so a doubt means no
const words = (text) => (text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// what publishers add to a title and what does not make it another book. a real subtitle does: "Dune: Messiah"
const BRACKETS = /[([{][^()[\]{}]*[)\]}]/g;
const ADDED = /[:;,.—–-]\s*(a novel|roman|a romance|an invention|роман|повесть|рассказы?|сборник|illustrated|annotated|unabridged|с иллюстрациями)\s*$|^(the|an?)\s+/giu;
const plain = (title) => words((title ?? '').replace(BRACKETS, ' ').trim().replace(ADDED, ' ')).join(' ');

// "Wells, H. G." and "Herbert George Wells" have one long word in common
export function isSameBook(book, found) {
  const title = plain(book.title);
  if (!title || title !== plain(found.title)) return false;
  const names = words(found.author).filter((word) => word.length > 2);
  return words(book.author).some((word) => names.includes(word));
}
