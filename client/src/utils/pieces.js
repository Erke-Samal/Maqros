// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a big file that is read in blocks. for the reading engine it looks like a File: only size, name and slice().
// the first page is on the screen before the whole book is here
const BLOCK = 256 * 1024;

// readPiece(from, to) gives an ArrayBuffer, `to` is not included. keep = how many blocks stay in memory
export function fileInPieces({ name, size, readPiece, keep = Infinity }) {
  const blocks = new Map(); // number -> promise of 256 KB. pdf.js asks for 64 KB many times in a row
  let whole;
  let waiting = 0; // pages that wait for their bytes now

  function block(number) {
    let bytes = blocks.get(number);
    if (!bytes) {
      const from = number * BLOCK;
      bytes = readPiece(from, Math.min(from + BLOCK, size));
      bytes.catch(() => blocks.delete(number));
    }
    blocks.delete(number); // the last used is at the end, so the first is the one to forget
    blocks.set(number, bytes);
    if (blocks.size > keep) blocks.delete(blocks.keys().next().value);
    return bytes;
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

  const file = {
    name,
    size,
    slice: (from, to = size) => ({
      arrayBuffer: () => read(from, to),
      text: async () => new TextDecoder().decode(await read(from, to)),
    }),
  };
  return {
    file,
    isBusy: () => waiting > 0,
    // the whole book is here, the blocks are not needed any more
    replace(blob) {
      whole = blob;
      blocks.clear();
    },
  };
}
