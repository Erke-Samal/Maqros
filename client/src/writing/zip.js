// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a zip without packing: an EPUB must begin with an unpacked file, and the pictures are packed already
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(bytes) {
  let sum = ~0;
  for (const byte of bytes) sum = TABLE[(sum ^ byte) & 255] ^ (sum >>> 8);
  return ~sum >>> 0;
}

const numbers = (...pairs) => {
  const view = new DataView(new ArrayBuffer(pairs.reduce((all, [size]) => all + size, 0)));
  let at = 0;
  for (const [size, value] of pairs) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
};

const DAY = (1 << 5) | 1; // 1980-01-01, so the same text is always the same file

// files = [[name, text or bytes]]. gives the parts of a Blob
export function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [title, content] of files) {
    const name = new TextEncoder().encode(title);
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    // version, flags (names in UTF-8), no packing, time, day, sum, size, size, length of the name, no more fields
    const about = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, DAY], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, name.length], [2, 0]];
    const head = numbers([4, 0x04034b50], ...about);
    parts.push(head, name, bytes);
    list.push(numbers([4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), name);
    at += head.length + name.length + bytes.length;
  }
  const size = list.reduce((all, part) => all + part.length, 0);
  return [...parts, ...list, numbers([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])];
}
