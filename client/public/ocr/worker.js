// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// reads the words from the picture of a page. the page gives it all files, see ocr.js
importScripts('/ocr/tesseract.js');

const SURE = 30; // of 100. less than this are lines and spots of pictures
const FULL = 10000; // places are parts of the page, so they fit any zoom

let core;
let api;

// a table of Tesseract: level, page, block, paragraph, line, word, left, top, width, height, confidence, text
function readTable(table, width, height) {
  const lines = [];
  let sum = 0;
  let letters = 0;
  for (const row of table.split('\n')) {
    const [level, , , , , , left, top, wide, high, sure, text] = row.split('\t');
    if (level === '4') lines.push([]);
    if (level !== '5' || !text?.trim()) continue;
    sum += sure * text.length;
    letters += text.length;
    if (sure < SURE) continue;
    const x = (value) => Math.round((value / width) * FULL);
    const y = (value) => Math.round((value / height) * FULL);
    lines.at(-1).push([x(left), y(top), x(wide), y(high), text.trim()]);
  }
  return { lines: lines.filter((line) => line.length), sure: letters ? sum / letters : 0, letters };
}

// a gray picture in the simplest format that Tesseract reads
function grayPicture(pixels, width, height) {
  const head = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
  const file = new Uint8Array(head.length + width * height);
  file.set(head);
  for (let i = 0, at = head.length; i < pixels.length; i += 4) file[at++] = (pixels[i] * 77 + pixels[i + 1] * 150 + pixels[i + 2] * 29) >> 8;
  return file;
}

const jobs = {
  async open({ wasm }) {
    core = await TesseractCore({ wasmBinary: wasm, print: () => {}, printErr: () => {} });
  },
  // bytes = the packed model, only when this worker sees the language for the first time
  async language({ lang, bytes }) {
    if (bytes) {
      const model = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')));
      core.FS.writeFile(`./${lang}.traineddata`, new Uint8Array(await model.arrayBuffer()));
    }
    api?.End();
    api = new core.TessBaseAPI();
    if (api.Init(null, lang, 1) === -1) throw new Error('the language of the recognition did not load');
    api.SetVariable('tessedit_pageseg_mode', '3'); // finds the columns itself
    api.SetVariable('thresholding_method', '2'); // Sauvola: the paper of an old book is not white everywhere
  },
  read({ pixels, width, height }) {
    core.FS.writeFile('/input', grayPicture(new Uint8Array(pixels), width, height));
    if (api.SetImageFile(1, 0) === 1) throw new Error('the picture of the page can not be read');
    api.Recognize(null);
    return readTable(api.GetTSVText(0), width, height);
  },
};

onmessage = async ({ data: { id, job, value } }) => {
  try {
    postMessage({ id, result: await jobs[job](value) });
  } catch (error) {
    postMessage({ id, error: error.message ?? String(error) });
  }
};
