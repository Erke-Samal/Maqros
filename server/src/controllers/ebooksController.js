// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { HttpError } from "../HttpError.js";
import * as ebooks from "../models/ebooks.js";
import { findMine } from "./findMine.js";

const myBook = (req) => findMine(ebooks.findById, req.params.id, req.user, "book");

// the first bytes say what the file really is. epub, cbz and fb2.zip are all zip inside,
// and a text has no sign at all,
// only there the name decides
function detectFormat(data, name) {
  const text = (from, to) => data.subarray(from, to).toString("latin1");
  const isComic = /\.cb[zr7t]$/i.test(name); // many .cbr are a zip with another name
  if (text(0, 5) === "%PDF-") return "pdf";
  if (text(0, 8) === "AT&TFORM") return "djvu";
  if (text(60, 68) === "BOOKMOBI") return "mobi"; // .mobi and .azw3
  if (text(60, 68) === "TEXtREAd") return "pdb";
  if (text(0, 4) === "ITSF") return "chm";
  if (text(0, 4) === "PK\x03\x04") {
    if (isComic) return "cbz";
    if (/\.(docx|odt)$/i.test(name)) return name.slice(name.lastIndexOf(".") + 1).toLowerCase();
    return /\.(fb2\.zip|fbz)$/i.test(name) ? "fbz" : "epub";
  }
  if (text(0, 6) === "Rar!\x1a\x07") return isComic ? "cbr" : null;
  if (text(0, 6) === "7z\xbc\xaf\x27\x1c") return isComic ? "cb7" : null;
  if (text(257, 262) === "ustar") return isComic ? "cbt" : null;
  if (text(0, 5) === "{\\rtf") return "rtf";
  if (text(0, 2000).includes("<FictionBook")) return "fb2";
  const utf16 = ["\xff\xfe", "\xfe\xff"].includes(text(0, 2)); // two bytes for a letter, so zeros are normal there
  if (!utf16 && data.subarray(0, 4096).includes(0)) return null;
  if (/\.txt$/i.test(name)) return "txt";
  if (/\.(md|markdown)$/i.test(name)) return "md";
  return /\.x?html?$/i.test(name) ? "html" : null;
}

const cleanTitle = (value) => String(value ?? "").replace(/[\s;,]+$/, "").trim().slice(0, 300);

export async function list(req, res) {
  res.json(await ebooks.findAll(req.user.id));
}

export async function getOne(req, res) {
  res.json(await myBook(req));
}

// POST /api/ebooks?name=file.epub&title=...&author=...  body = the file
export async function upload(req, res) {
  const data = req.body;
  if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, "send the file as application/octet-stream");
  const format = detectFormat(data, String(req.query.name ?? ""));
  if (!format) throw new HttpError(400, "supported: EPUB, PDF, DjVu, FB2, MOBI, AZW3, CBZ, CBR, CB7, CBT, DOCX, ODT, RTF, CHM, PDB, TXT, MD, HTML");

  const title = cleanTitle(req.query.title) || "Untitled";
  const author = cleanTitle(req.query.author) || null;

  const used = await ebooks.usedBytes(req.user.id);
  if (used + data.length > ebooks.MAX_LIBRARY_BYTES) {
    throw new HttpError(409, `your library is full (${ebooks.LIBRARY_MB} MB), delete a book first`);
  }
  const id = await ebooks.create(req.user.id, { title, author, format, data });
  res.status(201).json(await ebooks.findById(id));
}

// PATCH { title, author } from the "Edit" dialog
// PATCH { favorite: true } the star, { finished: true } the book is read
// PATCH { position, progress } from the reader while you turn pages
export async function update(req, res) {
  const { title, author, favorite, finished, position, progress } = req.body ?? {};
  if (title !== undefined) {
    if (!cleanTitle(title)) throw new HttpError(400, "check the fields", { title: "write a title" });
    const { id } = await myBook(req);
    await ebooks.saveDetails(id, cleanTitle(title), cleanTitle(author) || null);
    return res.json(await ebooks.findById(id));
  }
  if (favorite !== undefined) {
    if (typeof favorite !== "boolean") throw new HttpError(400, "favorite must be true or false");
    const { id } = await myBook(req);
    await ebooks.saveFavorite(id, favorite);
    return res.json(await ebooks.findById(id));
  }
  if (finished !== undefined) {
    if (typeof finished !== "boolean") throw new HttpError(400, "finished must be true or false");
    const { id } = await myBook(req);
    await ebooks.saveFinished(id, finished);
    return res.json(await ebooks.findById(id));
  }
  if (typeof position !== "string" || !position || position.length > 2000) {
    throw new HttpError(400, "position must be a text");
  }
  if (typeof progress !== "number" || !(progress >= 0 && progress <= 1)) {
    throw new HttpError(400, "progress must be a number 0..1");
  }
  const { id } = await myBook(req);
  await ebooks.saveProgress(id, position, progress);
  res.status(204).end();
}

export async function remove(req, res) {
  const { id } = await myBook(req);
  await ebooks.remove(id);
  res.status(204).end();
}

// the whole file, or a piece of it for "Range: bytes=0-65535" (the reader opens big pdf files this way)
export async function file(req, res) {
  const { id, sizeBytes } = await myBook(req);
  const ranges = req.range(sizeBytes); // undefined = no header, a number = a bad one
  if (typeof ranges === "number") {
    res.set("Content-Range", `bytes */${sizeBytes}`);
    throw new HttpError(416, "this file has no such bytes");
  }
  let from = 0;
  let to = sizeBytes - 1;
  // several ranges in one request are allowed to be ignored, then the answer is the whole file
  if (ranges?.type === "bytes" && ranges.length === 1) {
    from = ranges[0].start;
    to = ranges[0].end;
    res.status(206).set("Content-Range", `bytes ${from}-${to}/${sizeBytes}`);
  }
  res.set({
    "Content-Type": "application/octet-stream",
    // opened directly, the browser downloads it and never shows it as a page of my site
    "Content-Disposition": "attachment",
    "Content-Length": to - from + 1,
    "Accept-Ranges": "bytes",
    // a file never changes, so the second time the browser takes it from its own cache
    "Cache-Control": "private, max-age=2592000, immutable",
  });
  res.vary("Cookie"); // ...but not after logout or for another user
  // pipeline waits when the client is slow and stops when the tab is closed
  await pipeline(Readable.from(ebooks.readFile(id, from, to)), res).catch((err) => {
    if (err.code !== "ERR_STREAM_PREMATURE_CLOSE") throw err;
  });
}

export async function cover(req, res) {
  const { id } = await myBook(req);
  const data = await ebooks.readCover(id);
  if (!data) throw new HttpError(404, "no cover");
  res.set({ "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" });
  res.send(Buffer.from(data));
}

export async function setCover(req, res) {
  const data = req.body;
  if (!Buffer.isBuffer(data) || data[0] !== 0xff || data[1] !== 0xd8) throw new HttpError(400, "cover must be a jpeg");
  const { id } = await myBook(req);
  await ebooks.saveCover(id, data);
  res.status(204).end();
}
