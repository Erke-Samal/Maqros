// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the notes as a tree: book -> chapter -> note, in the order of the text

const numbersOf = (position) => (position ?? '').replace(/\[[^\]]*\]/g, '').match(/\d+/g)?.map(Number) ?? [];

// 'epubcfi(/6/8!/4/2)' stands before 'epubcfi(/6/10!/4/2)'
export function comparePlaces(a, b) {
  const [one, other] = [numbersOf(a), numbersOf(b)];
  const at = one.findIndex((number, i) => number !== other[i]);
  return at < 0 ? one.length - other.length : one[at] - (other[at] ?? -1);
}

// [{ id, title, notes, chapters: [{ title, notes }] }], id = '' for thoughts without a book.
// the book with the newest note is the first one, as in the list of the notes
export function treeOf(notes) {
  return [...Map.groupBy(notes, (note) => note.ebookId ?? '')].map(([id, own]) => {
    if (!id) return { id, title: null, notes: own, chapters: [] };
    const sorted = own.toSorted((a, b) => comparePlaces(a.position, b.position));
    const chapters = Map.groupBy(sorted, (note) => note.chapter ?? '');
    const loose = chapters.get('') ?? [];
    chapters.delete('');
    return { id, title: own[0].bookTitle, notes: loose, chapters: [...chapters].map(([title, list]) => ({ title, notes: list })) };
  });
}

// every link once: [one, other], only between the notes that are here
export function linksOf(notes) {
  const here = new Set(notes.map((note) => note.id));
  return notes.flatMap((note) => note.links?.filter((other) => note.id < other.id && here.has(other.id)).map((other) => [note.id, other.id]) ?? []);
}
