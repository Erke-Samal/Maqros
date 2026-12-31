// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// comics in .cbr, .cb7 and .cbt. inside they are the same pictures as in a .cbz
import { makeComicBook } from './foliate-js/comic-book.js';
import { MAX_FILE, MAX_FILES, maxTotal, SILENCE, TOO_BIG } from './unpack-limits.js';
import { mustCarry, readFile, scriptUrl, startWorker } from './worker-files.js';

// on Android: both scripts of the decoder in one, and its wasm
async function carryDecoder() {
  const [glue, script, wasm] = await Promise.all([
    readFile('/archive/libarchive.js', 'text'), readFile('/archive/worker.js', 'text'), readFile('/archive/libarchive.wasm', 'arrayBuffer'),
  ]);
  // an address of the app, the decoder makes the address of its wasm from it
  const here = JSON.stringify(new URL('/archive/libarchive.js', window.location.href).href);
  return { url: scriptUrl(glue.replaceAll('import.meta.url', here).replace('export default libarchive;', '') + script.replace(/^import .*$/m, '')), wasm };
}

export async function makeArchiveBook(file) {
  const { url, wasm } = mustCarry ? await carryDecoder() : { url: '/archive/worker.js' };
  const worker = startWorker(url, 'module', { silence: SILENCE, reason: TOO_BIG });
  try {
    const bytes = await file.arrayBuffer();
    const limits = { files: MAX_FILES, total: maxTotal(file.size), file: MAX_FILE, error: TOO_BIG };
    const files = new Map((await worker.ask('open', { bytes, wasm, limits }, [bytes])).map((one) => [one.name, one]));
    const book = await makeComicBook({
      entries: [...files.keys()].map((filename) => ({ filename })),
      loadBlob: (name) => worker.ask('file', files.get(name).index),
      getSize: (name) => files.get(name)?.size ?? 0,
    }, file);
    const { destroy } = book;
    book.destroy = () => {
      worker.stop();
      destroy();
    };
    return book;
  } catch (error) {
    worker.stop();
    throw error;
  }
}
