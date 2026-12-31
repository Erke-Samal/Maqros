// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// draws pages of a pdf away from the page. pdfium is a program in C++, but as wasm it sees only its own memory,
// so a broken or a bad file can't do anything outside
/* global Module, importScripts */
{
  const BLOCK = 256 * 1024; // pdfium reads 512 bytes at a time
  const KEEP_BLOCKS = 32;
  const MOST_PIXELS = 40_000_000;
  const TEXT = 1;
  const FORM = 5; // a group of other objects
  const HARMLESS = [2, 16]; // a link and a popup are not a part of the picture

  let give;
  const wasm = new Promise((resolve) => { give = resolve; });
  let stopped;
  const broken = new Promise((_, reject) => { stopped = reject; });
  broken.catch(() => {});
  let started;
  const ready = new Promise((resolve) => { started = resolve; });
  self.Module = {
    onRuntimeInitialized: () => started(),
    instantiateWasm(imports, done) {
      wasm.then((module) => WebAssembly.instantiate(module, imports)).then((instance) => done(instance)).catch(stopped);
      return {};
    },
  };

  let doc;
  const drawable = new Map(); // number of a page -> is everything for it in the file

  // pdfium wants the bytes at once and can't wait, that is possible only in a worker
  function reader(file) {
    const disk = new FileReaderSync();
    const blocks = new Map();
    function block(number) {
      const bytes = blocks.get(number) ?? new Uint8Array(disk.readAsArrayBuffer(file.slice(number * BLOCK, (number + 1) * BLOCK)));
      blocks.delete(number);
      blocks.set(number, bytes);
      if (blocks.size > KEEP_BLOCKS) blocks.delete(blocks.keys().next().value);
      return bytes;
    }
    return (_, from, to, size) => {
      from >>>= 0;
      if (from + size > file.size) return 0;
      for (let done = 0; done < size;) {
        const at = from + done;
        const part = block(Math.floor(at / BLOCK)).subarray(at % BLOCK, (at % BLOCK) + size - done);
        Module.HEAPU8.set(part, to + done);
        done += part.length;
      }
      return 1;
    };
  }

  // there are no fonts of the system here. a letter without its font would be an empty place
  function hasFonts(count, get) {
    for (let i = 0; i < count; i++) {
      const object = get(i);
      const type = Module._FPDFPageObj_GetType(object);
      if (type === TEXT && Module._FPDFFont_GetIsEmbedded(Module._FPDFTextObj_GetFont(object)) !== 1) return false;
      if (type === FORM && !hasFonts(Module._FPDFFormObj_CountObjects(object), (k) => Module._FPDFFormObj_GetObject(object, k))) return false;
    }
    return true;
  }

  function hasOnlyLinks(page) {
    for (let i = Module._FPDFPage_GetAnnotCount(page) - 1; i >= 0; i--) {
      const annotation = Module._FPDFPage_GetAnnot(page, i);
      const type = Module._FPDFAnnot_GetSubtype(annotation);
      Module._FPDFPage_CloseAnnot(annotation);
      if (!HARMLESS.includes(type)) return false;
    }
    return true;
  }

  const jobs = {
    async open({ file, module }) {
      give(module);
      await Promise.race([ready, broken]);
      Module._FPDF_InitLibrary();
      const access = Module._malloc(12); // FPDF_FILEACCESS: length, function, its first parameter
      Module.HEAPU32.set([file.size, Module.addFunction(reader(file), 'iiiii'), 0], access / 4);
      doc = Module._FPDF_LoadCustomDocument(access, 0);
      if (!doc) throw new Error('pdfium can not open it');
    },
    // null = this page is not for me
    draw({ index, scale, width, height }) {
      if (drawable.get(index) === false) return null;
      const page = Module._FPDF_LoadPage(doc, index);
      if (!page) return null;
      let bitmap = 0;
      try {
        if (!drawable.has(index)) {
          drawable.set(index, hasOnlyLinks(page) && hasFonts(Module._FPDFPage_CountObjects(page), (i) => Module._FPDFPage_GetObject(page, i)));
          if (!drawable.get(index)) return null;
        }
        width ??= Math.trunc(Module._FPDF_GetPageWidthF(page) * scale);
        height ??= Math.trunc(Module._FPDF_GetPageHeightF(page) * scale);
        if (width * height > MOST_PIXELS) return null;
        bitmap = Module._FPDFBitmap_Create(width, height, 1);
        if (!bitmap) return null;
        Module._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
        Module._FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0x10); // 0x10 = red first, as in a canvas
        const from = Module._FPDFBitmap_GetBuffer(bitmap);
        return { width, height, pixels: Module.HEAPU8.slice(from, from + width * height * 4).buffer };
      } finally {
        if (bitmap) Module._FPDFBitmap_Destroy(bitmap);
        Module._FPDF_ClosePage(page);
      }
    },
  };

  onmessage = async ({ data: { id, job, value } }) => {
    try {
      const result = await jobs[job](value);
      postMessage({ id, result }, result?.pixels ? [result.pixels] : []);
    } catch (error) {
      postMessage({ id, error: error.message ?? String(error) });
    }
  };
}
importScripts('/pdfium/pdfium.js');
