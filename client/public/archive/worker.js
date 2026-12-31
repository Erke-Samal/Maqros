// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// takes pictures out of .cbr, .cb7 and .cbt away from the page, so the reader doesn't freeze
import libarchive from './libarchive.js';

let core;
let call;
let size;
let start; // where the archive is in the memory of the decoder
let tooBig;
let maxFile;
let archive = 0;
let next = 0; // the entry that is read next. an archive can only be read forward

function rewind() {
  if (archive) call.close(archive);
  archive = call.open(start, size);
  next = 0;
}

function step() {
  const entry = call.next(archive);
  postMessage({}); // a long way to a page of a solid archive is not silence
  if (entry) next++;
  return entry;
}

const jobs = {
  async open({ bytes, wasm, limits: { files: most, total, file, error } }) {
    tooBig = error;
    maxFile = file;
    core = await libarchive({ print() {}, printErr() {}, ...(wasm && { wasmBinary: wasm }) });
    const number = 'number';
    call = {
      open: core.cwrap('reader_open', number, [number, number]),
      close: core.cwrap('reader_close', null, [number]),
      next: core.cwrap('reader_next', number, [number]),
      read: core.cwrap('reader_read', number, [number, number]),
      name: core.cwrap('entry_name', 'string', [number]),
      size: core.cwrap('entry_size', number, [number]),
      isFile: core.cwrap('entry_is_file', number, [number]),
      isLocked: core.cwrap('entry_is_locked', number, [number]),
      error: core.cwrap('reader_error', 'string', [number]),
      malloc: core.cwrap('malloc', number, [number]),
      free: core.cwrap('free', null, [number]),
    };
    size = bytes.byteLength;
    start = call.malloc(size);
    if (!start) throw new Error(tooBig);
    core.HEAPU8.set(new Uint8Array(bytes), start);
    rewind();
    const files = [];
    let left = total; // a solid archive is unpacked to the next file, so the sum is checked before the next step
    for (let entry = step(); entry; entry = step()) {
      left -= Math.max(0, call.size(entry));
      if (left < 0 || next > most) throw new Error(tooBig);
      if (call.isLocked(entry)) throw new Error('the archive has a password');
      if (call.isFile(entry)) files.push({ index: next - 1, name: call.name(entry) || `${next}`, size: call.size(entry) });
    }
    if (!files.length) throw new Error(call.error(archive) || 'the archive is empty');
    return files;
  },
  // pages are mostly asked one after another, then the archive goes on from where it is
  file(index) {
    if (next > index) rewind();
    let entry;
    do entry = step(); while (entry && next <= index);
    if (!entry) throw new Error(call.error(archive) || 'the archive is damaged');
    const length = call.size(entry);
    if (length > maxFile) throw new Error(tooBig);
    const data = call.read(archive, length);
    if (!data) {
      const message = call.error(archive) || 'the archive is damaged';
      rewind();
      throw new Error(message);
    }
    const blob = new Blob([core.HEAPU8.slice(data, data + length)]);
    call.free(data);
    return blob;
  },
};

onmessage = async ({ data: { id, job, value } }) => {
  try {
    postMessage({ id, result: await jobs[job](value) });
  } catch (error) {
    postMessage({ id, error: error.message ?? String(error) });
  }
};
