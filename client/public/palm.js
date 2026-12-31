// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// books of old Palm computers, .pdb. the text is cut into records of 4 KB, each one is packed by itself
const MAX_TEXT = 64 * 1024 * 1024;

function unpack(data) {
  const out = [];
  for (let i = 0; i < data.length;) {
    const byte = data[i++];
    if (byte >= 1 && byte <= 8) {
      for (const end = Math.min(i + byte, data.length); i < end; i++) out.push(data[i]);
    } else if (byte < 0x80) out.push(byte);
    else if (byte >= 0xc0) out.push(32, byte ^ 0x80);
    else {
      const pair = (byte << 8) | (data[i++] ?? 0);
      const distance = (pair >> 3) & 0x7ff;
      if (!distance || distance > out.length) continue; // one broken place is not the whole book
      for (let n = (pair & 7) + 3; n > 0; n--) out.push(out[out.length - distance]);
    }
  }
  return out;
}

export const isPalm = (start) => String.fromCharCode(...start.subarray(60, 68)) === 'TEXtREAd';

// { name, text }, both are still bytes, because nothing says their encoding
export function readPalm(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const records = view.getUint16(76);
  const starts = Array.from({ length: records }, (_, i) => view.getUint32(78 + i * 8));
  const record = (i) => bytes.subarray(starts[i], starts[i + 1] ?? bytes.length);
  const head = record(0);
  const packing = view.getUint16(starts[0]);
  const count = Math.min(view.getUint16(starts[0] + 8), records - 1);
  if (head.length < 16 || ![1, 2].includes(packing)) throw new Error('This Palm book is packed in a way that is not known');
  const parts = [];
  let size = 0;
  for (let i = 1; i <= count; i++) {
    const part = packing === 2 ? Uint8Array.from(unpack(record(i))) : record(i);
    size += part.length;
    if (size > MAX_TEXT) throw new Error('This Palm book is too big');
    parts.push(part);
  }
  const text = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    text.set(part, at);
    at += part.length;
  }
  const name = bytes.subarray(0, 32);
  return { name: name.subarray(0, name.includes(0) ? name.indexOf(0) : 32), text };
}
