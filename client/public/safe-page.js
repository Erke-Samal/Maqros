// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// The second wall against code inside a book, the first one is the CSP of the app. Every page of every format goes
// through here just before it is shown. What could run is replaced by an empty element in the same place, because the
// notes and the bookmarks remember a place by counting elements.
const HTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';

// a <template> is allowed everywhere, also in the head, and shows nothing. <noscript> shows nothing here too, but it is
// read in two different ways, so something could hide in it
const EMPTY = new Set(['script', 'iframe', 'frame', 'embed', 'applet', 'portal', 'fencedframe', 'noscript', 'template']);
const LINKS = new Set(['href', 'src', 'data', 'action', 'formaction', 'poster', 'background', 'from', 'to', 'by', 'values']);
const NEVER = new Set(['srcdoc', 'action', 'formaction', 'ping', 'classid', 'codebase', 'shadowrootmode']);

const localName = (name) => name.split(':').pop().toLowerCase();
// what is before the first colon. a browser skips spaces and control letters there. a picture as text can have many MB
const scheme = (value) => value.slice(0, value.indexOf(':') + 1).replace(/[\u0000-\u0020\u007f-\u00a0]/g, '').toLowerCase();
const isCode = (value) => ['javascript:', 'vbscript:'].includes(scheme(value));

function isBad(tag, name, value, attribute) {
  if (name.startsWith('on') || NEVER.has(name) || attribute.toLowerCase() === 'xml:base') return true;
  if (tag === 'object' && ['data', 'type'].includes(name)) return true; // only the text inside is left
  if (tag === 'base') return true;
  if (tag === 'meta' && name === 'http-equiv') return value.trim().toLowerCase() !== 'content-type';
  if (name === 'attributename') return /^(on|href$|src$)/.test(localName(value.trim())); // <animate> writes into a link
  if (!LINKS.has(name)) return false;
  if (name === 'values' ? value.split(';').some(isCode) : isCode(value)) return true;
  // the page behind such a link did not go through here
  if (['a', 'area'].includes(tag)) return ['data:', 'blob:'].includes(scheme(value));
  return tag === 'use' && !value.startsWith('#') && scheme(value) !== 'blob:';
}

// true = something was there
export function cleanDocument(doc) {
  let changed = false;
  for (const node of [...doc.childNodes]) {
    // an XSL style can write a new page
    if (node.nodeType !== 7 || node.target !== 'xml-stylesheet') continue;
    const types = node.data.match(/type/gi) ?? [];
    if (!types.length || (types.length === 1 && /(^|\s)type\s*=\s*(["'])text\/css\2/.test(node.data))) continue;
    node.remove();
    changed = true;
  }
  for (const element of [...doc.querySelectorAll('*')]) {
    const tag = localName(element.localName);
    if (EMPTY.has(tag) && element !== doc.documentElement) {
      const isEmpty = tag === 'template' && !element.attributes.length && !element.content?.hasChildNodes() && !element.hasChildNodes();
      if (isEmpty) continue;
      const empty = element.namespaceURI === SVG ? doc.createElementNS(SVG, 'g') : doc.createElementNS(HTML, 'template');
      if (element.id) empty.id = element.id; // a link can lead here
      element.replaceWith(empty);
      changed = true;
      continue;
    }
    // preconnect and the others only talk to the network
    if (tag === 'link' && element.hasAttribute('href') && !/(^|\s)stylesheet(\s|$)/i.test(element.getAttribute('rel') ?? '')) {
      element.removeAttribute('href');
      changed = true;
    }
    for (const attribute of [...element.attributes]) {
      if (!isBad(tag, localName(attribute.name), attribute.value, attribute.name)) continue;
      element.removeAttributeNode(attribute);
      changed = true;
    }
  }
  return changed;
}

// The text is read once more by the browser, so nothing in it may be understood in another way than here:
// XMLSerializer writes every < in a text or an attribute as &lt;, and comments are emptied.
function write(doc, type) {
  const comments = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  while (comments.nextNode()) comments.currentNode.data = '';
  if (type !== 'text/html') return new XMLSerializer().serializeToString(doc);

  // but in HTML nobody reads &gt; inside a <style>, so the styles are put back as they were
  const mark = `css-${[...crypto.getRandomValues(new Uint32Array(4))].join('-')}-`; // no book can guess it
  const styles = [...doc.querySelectorAll('style')].filter((style) => style.namespaceURI === HTML).map((style, index) => {
    const css = style.textContent.replaceAll('<', '\\3c ');
    style.textContent = `${mark}${index}.`;
    return css;
  });
  const text = new XMLSerializer().serializeToString(doc);
  return text.replace(new RegExp(`${mark}(\\d+)\\.`, 'g'), (_, index) => styles[index]);
}

export function safeText(text, type) {
  const doc = new DOMParser().parseFromString(text, type);
  if (!doc.documentElement) return '';
  // <script> as the whole file
  if (EMPTY.has(localName(doc.documentElement.localName))) return '';
  const isBroken = type !== 'text/html' && doc.querySelector('parsererror');
  return cleanDocument(doc) || isBroken ? write(doc, type) : text;
}

const typeOf = (type) => {
  if (type === 'text/html') return type;
  if (type === 'image/svg+xml') return type;
  if (type.endsWith('/xml') || type.endsWith('+xml')) return 'application/xhtml+xml';
  if (type === 'text/plain' || type.startsWith('image/')) return null; // nothing in it can run
  return 'text/html'; // the browser would guess, and this is its worst guess
};

// blob: address of a page -> address of the same page without code. free() when it is loaded
export async function safePage(src) {
  const blob = await (await fetch(src)).blob();
  const type = typeOf(blob.type.split(';')[0].trim().toLowerCase());
  // the encoding is told, so a <meta> can not change it. the text was made by us and is always UTF-8
  const url = URL.createObjectURL(type ? new Blob([safeText(await blob.text(), type)], { type: `${type};charset=utf-8` }) : blob);
  return { url, free: () => URL.revokeObjectURL(url) };
}
