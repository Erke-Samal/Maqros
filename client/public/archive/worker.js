// SPDX-License-Identifier: AGPL-3.0-or-later
// takes pictures out of .cbr, .cb7 and .cbt away from the page, so the reader doesn't freeze
import libarchive from './libarchive.js';

const FILES = [0o100000, 0]; // 0 = the program that made the archive did not say what it is
let core;
let call;
let size;
let start; // where the archive is in the memory of the decoder
let archive = 0;
let next = 0; // the entry that is read next. an archive can only be read forward

function rewind() {
  if (archive) call.close(archive);
  archive = call.open(start, size, null, 'en_US.UTF-8');
  next = 0;
}

function step() {
  const entry = call.next(archive);
  if (entry) next++;
  return entry;
}

const jobs = {
  async open({ bytes, wasm }) {
    core = await libarchive({ print() {}, printErr() {}, ...(wasm && { wasmBinary: wasm }) });
    const number = 'number';
    call = {
      open: core.cwrap('archive_open', number, [number, number, 'string', 'string']),
      close: core.cwrap('archive_close', null, [number]),
      next: core.cwrap('get_next_entry', number, [number]),
      read: core.cwrap('get_filedata', number, [number, number]),
      name: core.cwrap('archive_entry_pathname', 'string', [number]),
      size: core.cwrap('archive_entry_size', number, [number]),
      type: core.cwrap('archive_entry_filetype', number, [number]),
      isLocked: core.cwrap('archive_entry_is_encrypted', number, [number]),
      error: core.cwrap('archive_error_string', 'string', [number]),
      malloc: core.cwrap('malloc', number, [number]),
      free: core.cwrap('free', null, [number]),
    };
    size = bytes.byteLength;
    start = call.malloc(size);
    if (!start) throw new Error('the file is too big');
    core.HEAPU8.set(new Uint8Array(bytes), start);
    rewind();
    const files = [];
    for (let entry = step(); entry; entry = step()) {
      if (call.isLocked(entry)) throw new Error('the archive has a password');
      if (FILES.includes(call.type(entry))) files.push({ index: next - 1, name: call.name(entry) || `${next}`, size: call.size(entry) });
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
    const data = call.read(archive, length);
    if (data <= 0) {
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
