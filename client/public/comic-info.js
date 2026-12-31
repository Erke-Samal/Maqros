// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// ComicInfo.xml: what a comic says about itself. ComicRack began it, Kavita, Komga and Mihon write it too
const MAX = 2 * 1024 * 1024; // it is a page of text

export const findInfo = (names) => names.filter((name) => /(^|\/)comicinfo\.xml$/i.test(name)).sort((a, b) => a.length - b.length)[0];

// get(name) gives the text of a tag, pages = attributes of every <Page>
export function readInfo(get, pages = []) {
  const text = (name) => (get(name) ?? '').trim();
  const series = text('Series');
  const volume = text('Volume'); // some write the year of the series here
  const number = text('Number') || (Number(volume) > 0 && Number(volume) < 1900 ? volume : '');
  const named = [series, series && number].filter(Boolean).join(' ');
  const date = ['Year', 'Month', 'Day'].map(text);
  const metadata = {
    title: [named, text('Title')].filter(Boolean).join(': '),
    author: text('Writer') || text('Penciller'),
    language: text('LanguageISO'),
    publisher: text('Publisher'),
    description: text('Summary'),
    subject: text('Genre') ? text('Genre').split(/\s*,\s*/) : '',
    published: Number(date[0]) > 0 ? date[0] : '',
    belongsTo: series ? { series: { name: series, position: number || undefined } } : '',
  };
  const wide = new Set();
  for (const page of pages) {
    const index = Number(page.Image);
    if (/^true$/i.test(page.DoublePage ?? '') || Number(page.ImageWidth) > Number(page.ImageHeight)) wide.add(index);
  }
  return {
    metadata: Object.fromEntries(Object.entries(metadata).filter(([, value]) => value)),
    dir: /^yesandrighttoleft$/i.test(text('Manga')) ? 'rtl' : undefined,
    wide,
  };
}

// a broken file must not close the comic, so then it is as if there was none
export async function parseInfo(blob) {
  try {
    if (blob.size > MAX) return readInfo(() => '');
    const xml = new DOMParser().parseFromString(await blob.text(), 'text/xml');
    const tags = new Map([...xml.documentElement.children].map((tag) => [tag.localName, tag.textContent]));
    const pages = [...xml.getElementsByTagNameNS('*', 'Page')].map((page) => Object.fromEntries([...page.attributes].map(({ name, value }) => [name, value])));
    return readInfo((name) => tags.get(name), pages);
  } catch {
    return readInfo(() => '');
  }
}
