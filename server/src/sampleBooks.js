// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one free book for every format (Project Gutenberg), so the demo library is not empty on the first start
import fs from "node:fs";
import * as ebooks from "./models/ebooks.js";
import * as users from "./models/users.js";

const BOOKS = [
  ["alice-illustrations", "cbz", "Illustrations for Alice in Wonderland", "John Tenniel"],
  ["sherlock-holmes", "mobi", "The Adventures of Sherlock Holmes", "Arthur Conan Doyle"],
  ["time-machine", "fb2", "The Time Machine", "H. G. Wells"],
  ["foundations-of-geometry", "djvu", "The Foundations of Geometry", "David Hilbert"],
  ["calculus-made-easy", "pdf", "Calculus Made Easy", "Silvanus P. Thompson"],
  ["alice-in-wonderland", "epub", "Alice's Adventures in Wonderland", "Lewis Carroll"], // last added = first on the shelf
];

const readSample = (name) => fs.readFileSync(new URL(`../../samples/${name}`, import.meta.url));

export async function addSampleBooks() {
  const demo = await users.findByEmail("demo@maqros.app");
  for (const [file, format, title, author] of BOOKS) {
    const id = await ebooks.create(demo.id, { title, author, format, data: readSample(`${file}.${format}`) });
    // the fb2 has no picture inside, the site draws its cover from the title
    if (format !== "fb2") await ebooks.saveCover(id, readSample(`covers/${file}.jpg`));
  }
}
