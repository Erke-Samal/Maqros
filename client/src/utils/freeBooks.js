// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a book on the internet: the free libraries are asked together, the most similar titles go first
import { looksLike, otherKeyboard, plain } from './spelling.js';

const NAMES = { gutenberg: 'Project Gutenberg', 'wikisource-ru': 'Викитека', 'wikisource-en': 'Wikisource', 'wikisource-mul': 'Wikisource' };
// Kazakh texts are in the common Wikisource. Gutenberg knows the authors in cyrillic too
const librariesFor = (text) => (/\p{Script=Cyrillic}/u.test(text) ? ['wikisource-ru', 'wikisource-mul', 'gutenberg'] : ['gutenberg', 'wikisource-en']);

const wordsOf = (text) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// 0 = this title, 1 = all words are in the name, 2 = almost all right, 3 = the library knows why
function rank(entry, text) {
  const title = wordsOf(entry.title).join(' ');
  const wanted = wordsOf(text);
  if (title === wanted.join(' ')) return 0;
  const all = ` ${title} ${wordsOf(entry.author).join(' ')}`;
  if (wanted.every((word) => all.includes(` ${word}`))) return 1;
  return looksLike(text)(all) ? 2 : 3;
}

async function askAll(text, search, libraries = librariesFor(text)) {
  const answers = await Promise.allSettled(libraries.map((library) => search(library, text)));
  const good = answers.flatMap(({ value }, i) => (value ? [{ library: libraries[i], ...value }] : []));
  if (!good.length) throw answers[0].reason;
  const meant = good.find((answer) => answer.meant)?.meant ?? null;
  const entries = good.flatMap(({ library, entries: found }) => found.map((entry) => ({ ...entry, library, from: NAMES[library] })));
  return { entries, meant, empty: good.filter((answer) => !answer.entries.length).map(({ library }) => library), silent: libraries.filter((_, i) => answers[i].reason).map((library) => NAMES[library]) };
}

// search(library, text) -> { entries, meant }. the answer: { entries, meant, silent }, silent = who did not answer
export async function findFree(text, search) {
  let found = await askAll(text, search);
  // Wikisource knows the right words, Gutenberg does not
  const again = found.meant ? found.empty.filter((library) => library === 'gutenberg') : [];
  if (again.length) {
    const more = await askAll(found.meant, search, again).catch(() => null);
    if (more) found = { ...found, entries: [...found.entries, ...more.entries] };
  }
  const other = found.entries.length ? null : otherKeyboard(text);
  if (other) {
    const more = await askAll(other, search).catch(() => null);
    if (more?.entries.length) found = { ...more, meant: more.meant ?? other };
  }
  const wanted = found.meant ?? text;
  const entries = found.entries.map((entry) => [rank(entry, wanted), entry]).sort(([a], [b]) => a - b).map(([, entry]) => entry);
  return { entries, meant: entries.length ? found.meant : null, silent: [...new Set(found.silent)] };
}
