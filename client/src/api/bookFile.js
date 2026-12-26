// where the reader takes the file of a book from: this device, or the server (a big pdf comes in pieces)
import { ApiError, request } from './client.js';
import { findBook, hasCache, keepBook } from './bookCache.js';
import { fileNameFor } from '../utils/bookFiles.js';

const BIG_PDF = 4 * 1024 * 1024; // a smaller file comes at once anyway
const BLOCK = 256 * 1024;
const REST_PIECE = 4 * 1024 * 1024; // the server keeps files in parts of this size

// the kept books are in my own cache, so the browser doesn't need a second copy, and logout can remove everything
const options = (signal) => ({ as: 'response', signal, cache: hasCache ? 'no-store' : 'default' });

async function download(url, size, { signal, onProgress = () => {} }) {
  const res = await request(url, options(signal));
  const reader = res.body.getReader();
  const parts = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    received += value.length;
    onProgress(received / size);
  }
  if (received !== size) throw new ApiError('The file did not load completely, try again', 0);
  return new Blob(parts);
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// bytes from..to (without `to`). no connection for a moment must not leave an empty page, so it tries again
async function downloadPiece(url, from, to, signal) {
  for (;;) {
    try {
      const res = await request(url, { ...options(signal), headers: { Range: `bytes=${from}-${to - 1}` } });
      const bytes = await res.arrayBuffer();
      return res.status === 206 ? bytes : bytes.slice(from, to); // 200 = somebody on the way ignored Range
    } catch (err) {
      if (signal.aborted || err.status >= 400) throw err;
      await pause(2000);
    }
  }
}

// looks like a File for the reading engine, which uses only size, name and slice(). the first page
// is on the screen before the whole book is here
function remoteFile(url, name, size, signal, onWhole) {
  const blocks = new Map(); // number -> promise of 256 KB. pdf.js asks for 64 KB many times in a row
  let whole;
  let waiting = 0; // pages that wait for the server now

  function block(number) {
    if (!blocks.has(number)) {
      const from = number * BLOCK;
      const bytes = downloadPiece(url, from, Math.min(from + BLOCK, size), signal);
      bytes.catch(() => blocks.delete(number));
      blocks.set(number, bytes);
    }
    return blocks.get(number);
  }

  async function read(from, to) {
    if (whole) return whole.slice(from, to).arrayBuffer();
    const first = Math.floor(from / BLOCK);
    const last = Math.floor((to - 1) / BLOCK);
    const needed = Array.from({ length: last - first + 1 }, (_, i) => block(first + i));
    waiting++;
    try {
      const start = first * BLOCK;
      return await new Blob(await Promise.all(needed)).slice(from - start, to - start).arrayBuffer();
    } finally {
      waiting--;
    }
  }

  return {
    name,
    size,
    slice: (from, to = size) => ({
      arrayBuffer: () => read(from, to),
      text: async () => new TextDecoder().decode(await read(from, to)),
    }),
    // when the book is open the rest comes too, then the pages and the search don't wait for the server.
    // piece by piece, and a page that is needed now always goes first
    async downloadRest() {
      const parts = [];
      for (let from = 0; from < size; from += REST_PIECE) {
        do await pause(from ? 50 : 1500);
        while (waiting);
        parts.push(new Blob([await downloadPiece(url, from, Math.min(from + REST_PIECE, size), signal)]));
      }
      whole = new Blob(parts);
      blocks.clear();
      await onWhole(whole);
    },
  };
}

export async function openBookFile({ id, userId, format, createdAt, sizeBytes }, { onProgress, signal }) {
  // ?v= after db:reset a new book can get an old id
  const url = `/api/ebooks/${id}/file?v=${Date.parse(createdAt)}`;
  const name = fileNameFor(format);
  const keep = async (blob) => !signal.aborted && keepBook(userId, url, blob);

  const saved = await findBook(userId, url);
  if (saved?.size === sizeBytes) return new File([saved], name);
  if (format === 'pdf' && sizeBytes > BIG_PDF) return remoteFile(url, name, sizeBytes, signal, keep);
  const blob = await download(url, sizeBytes, { signal, onProgress });
  keep(blob); // the reader doesn't wait for it
  return new File([blob], name);
}
