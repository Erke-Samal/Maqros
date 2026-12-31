// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// translation with a downloaded model (bergamot/worker.js), on this device
import { mustCarry, readFile, scriptUrl, startWorker } from './worker-files.js';

async function workerUrl() {
  if (!mustCarry) return '/bergamot/worker.js';
  const [glue, script] = await Promise.all([readFile('/bergamot/bergamot-translator.js', 'text'), readFile('/bergamot/worker.js', 'text')]);
  return scriptUrl(`${glue}\n${script.replace(/^importScripts.*$/m, '')}`);
}

// files = { model, words, letters, maybe letters2 } as ArrayBuffers, they are given away
export async function startTranslator({ from, to, files }) {
  const [url, wasm] = await Promise.all([workerUrl(), readFile('/bergamot/bergamot-translator.wasm', 'arrayBuffer')]);
  const worker = startWorker(url);
  await worker.ask('open', { wasm, from, to, files }, [wasm, ...Object.values(files)]).catch((error) => {
    worker.stop();
    throw error;
  });
  return { translate: (text) => worker.ask('translate', text), stop: worker.stop };
}
