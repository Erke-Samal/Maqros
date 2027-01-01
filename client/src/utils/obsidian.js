// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// notes -> markdown -> Obsidian. no plugin needed: Obsidian opens links like obsidian://new?file=...&content=...
// docs: https://help.obsidian.md/Extending+Obsidian/Obsidian+URI
import { bookLink, copyText, openUrl, saveFile } from '#api/platform.js';
import { t } from '../i18n/index.js';
import { placeName } from './reference.js';

const FOLDER = 'Maqros';

// empty = the vault that was opened last
export const getVault = () => localStorage.getItem('obsidian-vault') ?? '';
export const setVault = (name) => localStorage.setItem('obsidian-vault', name.trim());

// these characters are not allowed in file names or break [[links]]
export function safeName(title) {
  return title.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Untitled';
}

const quoteLines = (text) => text.split('\n').map((line) => `> ${line}`).join('\n');

const DOTS = { yellow: '🟡', green: '🟢', blue: '🔵', pink: '🌸', orange: '🟠', purple: '🟣', red: '🔴', teal: '🩵', brown: '🟤', gray: '🩶' }; // Obsidian has no colored quotes

export function noteToMarkdown(note) {
  const parts = [];
  const place = placeName(note);
  if (note.kind === 'bookmark') parts.push(`🔖 ${t('Bookmark')}${place ? `: ${place}` : ''}`);
  else if (note.kind === 'highlight') parts.push([DOTS[note.color], place && `*${place}*`].filter(Boolean).join(' '));
  else if (place) parts.push(`*${place}*`);
  if (note.question) parts.push(`**${note.question}**`);
  if (note.hasPicture) parts.push(`🖼 ${t('Picture')}`); // it stays in the app, the link leads to it
  if (note.quote) parts.push(quoteLines(note.quote));
  if (note.text) parts.push(note.text);
  if (note.ebookId && note.position) {
    parts.push(`[${t('Open in the book')}](${bookLink(note.ebookId, note.position)})`);
  }
  // the file of a book has its name, so the graph of Obsidian shows which books belong together
  const others = new Set((note.links ?? []).map((other) => other.bookTitle).filter((title) => title && title !== note.bookTitle));
  if (others.size) parts.push([...others].map((title) => `[[${safeName(title)}]]`).join(' '));
  return parts.filter(Boolean).join('\n\n');
}

const SECTIONS = [
  ['highlight', 'Quotes and comments'],
  ['thought', 'Thoughts'],
  ['bookmark', 'Bookmarks'],
];

// one file for the whole book, with properties on top
export function bookToMarkdown({ title, author }, notes) {
  const head = ['---', `title: ${JSON.stringify(title)}`];
  if (author) head.push(`author: ${JSON.stringify(author)}`);
  head.push('tags:', '  - book', '---', '', `# ${title}`);
  const body = SECTIONS.map(([kind, name]) => {
    const list = notes.filter((n) => n.kind === kind).reverse(); // oldest first, like in the book
    return list.length ? `## ${t(name)}\n\n${list.map(noteToMarkdown).join('\n\n---\n\n')}` : '';
  }).filter(Boolean);
  return `${head.join('\n')}\n\n${body.join('\n\n')}\n`;
}

// a page can't ask "is Obsidian installed?". but when the app (or the browser's question about it) opens,
// this page loses the focus. nothing happened for 2.5 seconds -> probably there is no Obsidian here
function launch(url) {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('blur', done);
      resolve();
    };
    const fail = () => {
      clearTimeout(timer);
      window.removeEventListener('blur', done);
      reject(new Error(t('Obsidian did not open. Is it installed? Markdown works without it')));
    };
    const timer = setTimeout(fail, 2500);
    window.addEventListener('blur', done);
    openUrl(url).catch(fail);
  });
}

async function send(fileName, content, append) {
  const params = { file: `${FOLDER}/${safeName(fileName)}` };
  if (getVault()) params.vault = getVault();
  if (append) params.append = 'true';
  // a link can't be very long, so big texts go through the clipboard
  if (encodeURIComponent(content).length > 1500) {
    await copyText(content);
    params.clipboard = 'true';
  } else {
    params.content = content;
  }
  // URLSearchParams would write spaces as "+", Obsidian doesn't understand that
  const query = Object.entries(params).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  await launch(`obsidian://new?${query}`);
}

// one note is added to the end of the book's file
export const sendNote = (note) => send(note.bookTitle ?? 'Thoughts', `${noteToMarkdown(note)}\n`, true);
// everything at once makes a new file, an old one is never overwritten
export const sendBook = (book, notes) => send(`${book.title} (all notes)`, bookToMarkdown(book, notes), false);

export const downloadNote = (note) => saveFile(`${safeName(note.bookTitle ?? 'Thought')}.md`, `${noteToMarkdown(note)}\n`);
export const downloadBook = (book, notes) => saveFile(`${safeName(book.title)}.md`, bookToMarkdown(book, notes));

// all my notes in one text, a chapter for every book
export function allToMarkdown(notes) {
  const books = Map.groupBy(notes, (note) => note.bookTitle ?? 'Thoughts');
  const parts = [...books].map(([title, list]) => `# ${title}\n\n${list.reverse().map(noteToMarkdown).join('\n\n---\n\n')}`);
  return `${parts.join('\n\n')}\n`;
}
export const downloadAll = (notes) => saveFile('Maqros notes.md', allToMarkdown(notes));
export const sendAll = (notes) => send('All notes', allToMarkdown(notes), false);
