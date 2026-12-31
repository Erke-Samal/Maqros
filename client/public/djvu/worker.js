// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// decodes djvu pages away from the page, so the reader doesn't freeze. source of the wasm: client/djvu-wasm
import init, { Book } from './maqros_djvu.js';

let book;
const jobs = {
  async open({ bytes, wasm }) {
    await init(wasm && { module_or_path: wasm });
    book = Book.open(new Uint8Array(bytes));
    return { count: book.count(), contents: JSON.parse(book.contents()) };
  },
  draw(index) {
    const page = book.draw(index);
    const { width, height, png } = page;
    const words = JSON.parse(page.words);
    page.free();
    return { width, height, words, image: new Blob([png], { type: 'image/png' }) };
  },
  // djvu puts control characters between lines and columns, search needs simple spaces
  text: (index) => book.text(index).replace(/[\x00-\x1f]+/g, ' '),
};

onmessage = async ({ data: { id, job, value } }) => {
  try {
    postMessage({ id, result: await jobs[job](value) });
  } catch (error) {
    postMessage({ id, error: error.message ?? String(error) });
  }
};
