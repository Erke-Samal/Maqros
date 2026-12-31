// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// translates with one model of Mozilla. the page gives it all files, see translator.js
importScripts('/bergamot/bergamot-translator.js');

const MEMORY = 40 * 1024 * 1024; // it grows by itself

// the settings of Firefox. the engine reads them as yaml
const CONFIG = {
  'beam-size': 1, normalize: '1.0', 'word-penalty': 0, 'max-length-break': 128, 'mini-batch-words': 1024, workspace: 128,
  'max-length-factor': '2.0', 'skip-cost': true, 'cpu-threads': 0, quiet: true, 'quiet-translation': true,
  'gemm-precision': 'int8shiftAlphaAll', alignment: 'soft',
};
const config = Object.entries(CONFIG).map(([key, value]) => `${key}: ${value}\n`).join('');

let engine;
let model;
let service;

function toMemory(bytes, align) {
  const memory = new engine.AlignedMemory(bytes.byteLength, align);
  memory.getByteArrayView().set(new Uint8Array(bytes));
  return memory;
}

const jobs = {
  async open({ wasm, from, to, files }) {
    engine = await new Promise((resolve, reject) => {
      const made = loadBergamot({
        INITIAL_MEMORY: MEMORY, wasmBinary: wasm, print: () => {}, printErr: () => {},
        onAbort: () => reject(new Error('the engine stopped')),
        onRuntimeInitialized: () => setTimeout(() => resolve({ engine: made })), // "made" is not here yet
      });
    }).then((ready) => ready.engine);
    const letters = new engine.AlignedMemoryList();
    letters.push_back(toMemory(files.letters, 64));
    if (files.letters2) letters.push_back(toMemory(files.letters2, 64)); // Chinese, Japanese and Korean have their own
    model = new engine.TranslationModel(from, to, config, toMemory(files.model, 256), toMemory(files.words, 64), letters, null);
    service = new engine.BlockingService({ cacheSize: 0 });
  },
  translate(text) {
    const texts = new engine.VectorString();
    const options = new engine.VectorResponseOptions();
    let answers;
    try {
      texts.push_back(text);
      options.push_back({ qualityScores: false, alignment: false, html: false });
      answers = service.translate(model, texts, options);
      return answers.get(0).getTranslatedText();
    } finally {
      texts.delete();
      options.delete();
      answers?.delete();
    }
  },
};

onmessage = async ({ data: { id, job, value } }) => {
  try {
    postMessage({ id, result: await jobs[job](value) });
  } catch (error) {
    postMessage({ id, error: error?.message ?? String(error) }); // the engine throws numbers
  }
};
