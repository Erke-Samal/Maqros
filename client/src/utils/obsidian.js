// notes -> markdown -> Obsidian. no plugin needed: Obsidian opens links like obsidian://new?file=...&content=...
// docs: https://help.obsidian.md/Extending+Obsidian/Obsidian+URI
const FOLDER = 'Maqros';

// empty = the vault that was opened last
export const getVault = () => localStorage.getItem('obsidian-vault') ?? '';
export const setVault = (name) => localStorage.setItem('obsidian-vault', name.trim());

// these characters are not allowed in file names or break [[links]]
export function safeName(title) {
  return title.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Untitled';
}

const quoteLines = (text) => text.split('\n').map((line) => `> ${line}`).join('\n');

export function noteToMarkdown(note) {
  const parts = [];
  if (note.kind === 'bookmark') parts.push(`🔖 Bookmark${note.chapter ? `: ${note.chapter}` : ''}`);
  else if (note.chapter) parts.push(`*${note.chapter}*`);
  if (note.quote) parts.push(quoteLines(note.quote));
  if (note.text) parts.push(note.text);
  if (note.ebookId && note.position) {
    // ( and ) would end the markdown link too early
    const at = encodeURIComponent(note.position).replaceAll('(', '%28').replaceAll(')', '%29');
    parts.push(`[Open in the book](${window.location.origin}/read/${note.ebookId}?at=${at})`);
  }
  return parts.join('\n\n');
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
    return list.length ? `## ${name}\n\n${list.map(noteToMarkdown).join('\n\n---\n\n')}` : '';
  }).filter(Boolean);
  return `${head.join('\n')}\n\n${body.join('\n\n')}\n`;
}

async function send(fileName, content, append) {
  const params = { file: `${FOLDER}/${safeName(fileName)}` };
  if (getVault()) params.vault = getVault();
  if (append) params.append = 'true';
  // a link can't be very long, so big texts go through the clipboard
  if (encodeURIComponent(content).length > 1500) {
    await navigator.clipboard.writeText(content);
    params.clipboard = 'true';
  } else {
    params.content = content;
  }
  // URLSearchParams would write spaces as "+", Obsidian doesn't understand that
  const query = Object.entries(params).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  window.location.href = `obsidian://new?${query}`;
}

// one note is added to the end of the book's file
export const sendNote = (note) => send(note.bookTitle ?? 'Thoughts', `${noteToMarkdown(note)}\n`, true);
// everything at once makes a new file, an old one is never overwritten
export const sendBook = (book, notes) => send(`${book.title} (all notes)`, bookToMarkdown(book, notes), false);

export function downloadMarkdown(book, notes) {
  const url = URL.createObjectURL(new Blob([bookToMarkdown(book, notes)], { type: 'text/markdown' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeName(book.title)}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
