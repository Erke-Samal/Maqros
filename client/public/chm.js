// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// .chm is a small file system with web pages. this reads its list of files and gives one file at a time
import { unpackLzx } from './lzx.js';

const PACKED = '::DataSpace/Storage/MSCompressed/';
const TABLE = `${PACKED}Transform/{7FC28940-9D31-11D0-9B27-00A0C91E9C7C}/InstanceData/ResetTable`;
const FRAME = 0x8000;
const MAX_FILE = 64 * 1024 * 1024;
const MAX_PIECE = 16 * 1024 * 1024;
const KEPT = 16; // unpacked pieces, the next page is often in the same one

const broken = () => new Error('This CHM file is broken');

// numbers of any length, seven bits in a byte
function numberAt(bytes, at) {
  let value = 0;
  for (let i = 0; i < 9; i++) {
    const byte = bytes[at++];
    if (byte === undefined) break;
    value = value * 128 + (byte & 127);
    if (byte < 128) return [value, at];
  }
  throw broken();
}

function readList(chunk, files) {
  const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.length);
  const end = chunk.length - view.getUint32(4, true);
  let at = 20;
  while (at < end) {
    const [length, start] = numberAt(chunk, at);
    const name = new TextDecoder().decode(chunk.subarray(start, start + length));
    const [section, afterSection] = numberAt(chunk, start + length);
    const [offset, afterOffset] = numberAt(chunk, afterSection);
    const [size, next] = numberAt(chunk, afterOffset);
    files.set(name.toLowerCase(), { name, section, offset, size }); // links don't care about capital letters
    at = next;
  }
}

export async function openChm(blob) {
  const part = async (from, size) => {
    if (!(from >= 0 && size >= 0 && from + size <= blob.size)) throw broken();
    return new Uint8Array(await blob.slice(from, from + size).arrayBuffer());
  };
  const long = (view, at) => Number(view.getBigUint64(at, true));

  const head = new DataView((await part(0, 96)).buffer);
  if (head.getUint32(0) !== 0x49545346) throw broken(); // ITSF
  const listAt = long(head, 72);
  const listHead = new DataView((await part(listAt, 84)).buffer);
  const headSize = listHead.getUint32(8, true);
  const chunkSize = listHead.getUint32(16, true);
  const chunks = listHead.getUint32(44, true);
  if (chunkSize < 32 || chunkSize > 1024 * 1024) throw broken();
  const list = await part(listAt + headSize, chunkSize * chunks);
  const files = new Map();
  for (let i = 0; i < chunks; i++) {
    const chunk = list.subarray(i * chunkSize, (i + 1) * chunkSize);
    if (String.fromCharCode(...chunk.subarray(0, 4)) === 'PMGL') readList(chunk, files); // the others are an index of these
  }
  const dataAt = head.getUint32(4, true) > 2 ? long(head, 88) : listAt + long(head, 80);

  const plain = (name) => {
    const file = files.get(name.toLowerCase());
    if (file?.section !== 0) throw broken();
    return part(dataAt + file.offset, file.size);
  };

  // the packed part begins anew after every few frames, so only the pieces that are needed get unpacked
  let packed;
  async function openPacked() {
    const control = new DataView((await plain(`${PACKED}ControlData`)).buffer);
    const unit = control.getUint32(8, true) === 2 ? FRAME : 1;
    const frames = (control.getUint32(12, true) * unit) / FRAME;
    const windowBits = Math.log2(control.getUint32(16, true) * unit);
    const table = new DataView((await plain(TABLE)).buffer);
    const count = table.getUint32(4, true);
    const first = table.getUint32(12, true);
    const [size, packedSize, frameSize] = [16, 24, 32].map((at) => long(table, at));
    const pieceSize = frames * FRAME;
    if (!Number.isInteger(frames) || frames < 1 || pieceSize > MAX_PIECE || frameSize !== FRAME || !(windowBits >= 15 && windowBits <= 21)
      || !Number.isInteger(windowBits) || first + count * 8 > table.byteLength) throw broken();
    const start = (frame) => (frame < count ? long(table, first + frame * 8) : packedSize);
    const content = files.get(`${PACKED}Content`.toLowerCase());
    if (content?.section !== 0) throw broken();
    const ready = new Map();
    return {
      pieceSize,
      piece(index) {
        let piece = ready.get(index);
        if (!piece) {
          const from = start(index * frames);
          piece = part(dataAt + content.offset + from, start((index + 1) * frames) - from)
            .then((data) => unpackLzx(data, windowBits, Math.min(pieceSize, size - index * pieceSize)));
        }
        ready.delete(index);
        ready.set(index, piece); // the newest is the last
        if (ready.size > KEPT) ready.delete(ready.keys().next().value);
        return piece;
      },
    };
  }

  async function read(name) {
    const file = files.get(name.toLowerCase());
    if (!file) return null;
    if (file.size > MAX_FILE) throw broken();
    if (!file.section) return part(dataAt + file.offset, file.size);
    const { pieceSize, piece } = await (packed ??= openPacked());
    const out = new Uint8Array(file.size);
    for (let done = 0; done < file.size;) {
      const at = file.offset + done;
      const from = at % pieceSize;
      const bytes = (await piece(Math.floor(at / pieceSize))).subarray(from, from + file.size - done);
      if (!bytes.length) throw broken();
      out.set(bytes, done);
      done += bytes.length;
    }
    return out;
  }

  return { files, read };
}

// languages of Windows -> encodings of its old texts
const ENCODINGS = {
  1250: [0x05, 0x0e, 0x15, 0x18, 0x1a, 0x1b, 0x1c, 0x24], 1251: [0x02, 0x19, 0x22, 0x23, 0x2f, 0x3f, 0x40, 0x44], 1253: [0x08], 1254: [0x1f, 0x2c],
  1255: [0x0d], 1256: [0x01, 0x20, 0x29], 1257: [0x25, 0x26, 0x27], 1258: [0x2a], 874: [0x1e],
};
export function encodingOf(language) {
  const main = language & 0x3ff;
  if (main === 0x04) return [0x0804, 0x1004].includes(language) ? 'gbk' : 'big5';
  if (main === 0x11) return 'shift_jis';
  if (main === 0x12) return 'euc-kr';
  const page = Object.keys(ENCODINGS).find((one) => ENCODINGS[one].includes(main)) ?? 1252;
  return `windows-${page}`;
}

// the file #SYSTEM: { contents, start, title (still bytes), language }
export function readSystem(bytes) {
  const info = {};
  if (!bytes) return info;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  for (let at = 4; at + 4 <= bytes.length;) {
    const code = view.getUint16(at, true);
    const size = view.getUint16(at + 2, true);
    const value = bytes.subarray(at + 4, at + 4 + size);
    const name = { 0: 'contents', 2: 'start', 3: 'title' }[code];
    if (name) info[name] = value.subarray(0, value.includes(0) ? value.indexOf(0) : value.length);
    if (code === 4 && value.length >= 4) info.language = view.getUint32(at + 4, true);
    at += 4 + size;
  }
  return info;
}

// a link inside the file -> [the full name of the page, the place on it]. null = it leads outside
export function resolveInside(link, page = '/') {
  let href = link.trim().replace(/^(ms-its|mk:@msitstore|its):[^:]*::/i, '').replaceAll('\\', '/');
  if (/^[a-z][\w+.-]*:/i.test(href) || href.startsWith('//')) return null;
  const [, path, , place = ''] = href.match(/^([^#?]*)(\?[^#]*)?#?(.*)$/s);
  href = path;
  try {
    href = decodeURIComponent(path);
  } catch {
    // a real % in the name
  }
  if (!href) return [page, place];
  const steps = href.startsWith('/') ? [] : page.split('/').slice(1, -1);
  for (const step of href.split('/')) {
    if (step === '..') steps.pop();
    else if (step && step !== '.') steps.push(step);
  }
  return [`/${steps.join('/')}`, place];
}
