// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a .chm as a book: every page of it is a chapter, its own table of contents is the table of contents
import { encodingOf, openChm, readSystem, resolveInside } from './chm.js';
import { decode } from './plain-text.js';
import { cleanPage, encodingTag } from './text-book.js';

const PICTURES = { png: 'png', gif: 'gif', jpg: 'jpeg', jpeg: 'jpeg', bmp: 'bmp', webp: 'webp' };
const isPage = (name) => /^\/[^#$].*\.x?html?$/i.test(name);

const dataUrl = (bytes, type) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(new Blob([bytes], { type }));
});

// the contents are lists of <object>, and nobody closes the tags there, so only the depth of a list is looked at
function readContents(html) {
  const toc = [];
  const open = [];
  for (const object of new DOMParser().parseFromString(html, 'text/html').querySelectorAll('li object, ul object')) {
    const field = (name) => object.querySelector(`param[name="${name}" i]`)?.getAttribute('value')?.trim() ?? '';
    const label = field('Name').replace(/\s+/g, ' ');
    if (!label) continue;
    let depth = 0;
    for (let up = object.closest('ul'); up; up = up.parentElement?.closest('ul')) depth += 1;
    const item = { label, href: field('Local') ? resolveInside(field('Local'))?.filter(Boolean).join('#') : undefined, subitems: null };
    while (open.length && open.at(-1).depth >= depth) open.pop();
    if (open.length) (open.at(-1).item.subitems ??= []).push(item);
    else toc.push(item);
    open.push({ depth, item });
  }
  return toc;
}

export async function makeChmBook(file) {
  const chm = await openChm(file);
  const system = readSystem(await chm.read('/#SYSTEM'));
  const encoding = encodingOf(system.language ?? 0);
  const text = (bytes) => decode(bytes, encodingTag(bytes) ?? encoding);

  const named = system.contents && `/${text(system.contents)}`;
  const list = [named, ...chm.files.keys()].find((name) => name && /\.hhc$/i.test(name) && chm.files.has(name.toLowerCase()));
  const toc = list ? readContents(text(await chm.read(list))) : [];

  // the order of the contents, then the pages that only links lead to
  const inContents = new Set();
  const visit = (items) => items.forEach((item) => {
    const key = item.href?.split('#')[0].toLowerCase();
    if (chm.files.has(key) && isPage(key)) inContents.add(key);
    else item.href = undefined; // a site, or a title without a page
    visit(item.subitems ?? []);
  });
  visit(toc);
  // a title without a page leads to the first page below it
  const fill = (items) => items.forEach((item) => {
    fill(item.subitems ?? []);
    item.href ??= item.subitems?.find((sub) => sub.href)?.href;
  });
  fill(toc);
  const start = system.start && resolveInside(text(system.start))?.[0].toLowerCase();
  const first = start && inContents.size && !inContents.has(start) && chm.files.has(start) && isPage(start) ? [start] : [];
  const pages = [...new Set([...first, ...inContents, ...[...chm.files.keys()].filter(isPage)])];
  if (!pages.length) throw new Error('there is no text in this file');
  const places = new Map(pages.map((page, index) => [page, index]));

  async function makePage(name) {
    const picture = async (src) => {
      const inside = resolveInside(src, name)?.[0];
      const type = PICTURES[inside?.split('.').pop().toLowerCase()];
      const bytes = type && await chm.read(inside).catch(() => null);
      return bytes ? dataUrl(bytes, `image/${type}`) : null;
    };
    const link = (href) => {
      const inside = resolveInside(href, name);
      return inside && places.has(inside[0].toLowerCase()) ? inside.filter(Boolean).join('#') : null;
    };
    return cleanPage(text(await chm.read(name)), { kind: 'chm', picture, link });
  }

  const urls = new Map();
  const sections = pages.map((name, index) => ({
    id: index,
    size: chm.files.get(name).size + 1,
    linear: !inContents.size || inContents.has(name) || first.includes(name) ? 'yes' : 'no',
    load: () => {
      if (!urls.has(index)) urls.set(index, makePage(name).then((page) => URL.createObjectURL(new Blob([page], { type: 'text/html' }))));
      return urls.get(index);
    },
    createDocument: async () => new DOMParser().parseFromString(await makePage(name), 'text/html'),
  }));

  const placeOf = (href) => {
    const [page, ...id] = href.replace(/^#/, '').split('#'); // in a page all links begin with #
    return [page, id.join('#')];
  };
  const find = (page, id) => page.getElementById(id) ?? page.body;
  return {
    metadata: { title: system.title ? text(system.title).trim() : '', author: '', language: '' },
    sections,
    toc: toc.length ? toc : null,
    resolveHref: (href) => {
      const [page, id] = placeOf(href);
      const index = places.get(page.toLowerCase());
      return index === undefined ? null : { index, anchor: id ? (doc) => find(doc, id) : () => 0 };
    },
    splitTOCHref: (href) => {
      const [page, id] = placeOf(href ?? '');
      return [places.get(page.toLowerCase()), id || null];
    },
    getTOCFragment: (page, id) => (id ? find(page, id) : page.body),
    isExternal: (href) => /^\w+:/.test(href),
    getCover: () => null,
    destroy: () => urls.forEach((url) => url.then(URL.revokeObjectURL, () => {})),
  };
}
