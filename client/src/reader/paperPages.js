// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the pages of the printed book, if the file knows them: an epub has a list of the places where they begin,
// a pdf has a number for every page. they are what people write in a paper: "p. 45"

// "Page 45" and "p45" are 45, "xii" stays
export const cleanLabel = (label) => String(label ?? '').trim().replace(/^(?:page|pg|p|стр|с)[\s._-]*(?=\d)/i, '');

const numberOf = (label) => (/^\d+$/.test(label) ? Number(label) : 0);

export function paperPages({ pageList, pageLabels }) {
  const all = pageLabels
    ? pageLabels.map((label, index) => ({ label: cleanLabel(label), target: index }))
    : (pageList ?? []).map(({ label, href }) => ({ label: cleanLabel(label), target: href }));
  const known = all.filter(({ label, target }) => label && target != null);
  // many a pdf only counts its own pages once more
  if (known.every(({ label, target }) => label === String(target + 1))) return null;

  return {
    onlyNumbers: known.every(({ label }) => numberOf(label)),
    labelOf: (index) => (pageLabels ? all[index]?.label : undefined),
    // where the page begins. an empty page is often not in the list, then it is the one before it
    find(text) {
      const wanted = cleanLabel(text).toLowerCase();
      if (!wanted) return null;
      const same = known.find(({ label }) => label.toLowerCase() === wanted);
      if (same) return same.target;
      const before = known.filter(({ label }) => numberOf(label) && numberOf(label) <= numberOf(wanted));
      return before.sort((a, b) => numberOf(b.label) - numberOf(a.label))[0]?.target ?? null;
    },
  };
}

// a screen can hold the end of one page and the start of another
export const pageSpan = (first, last) => (first && last && first !== last ? `${first}–${last}` : first || last || '');
