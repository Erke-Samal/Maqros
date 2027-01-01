// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// files that were dropped on the page. a folder is opened too, and only the books in it are taken
import { isAudioFile, isBookFile } from './bookFiles.js';

const isText = (name) => /\.(txt|md|markdown|x?html?)$/i.test(name); // in a folder it is rarely a book
const read = (work) => new Promise((resolve, reject) => { work(resolve, reject); });

async function filesIn(folder) {
  const reader = folder.createReader();
  const files = [];
  for (;;) {
    const entries = await read((yes, no) => reader.readEntries(yes, no)); // at most 100 at once
    if (!entries.length) return files;
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory) files.push(...await filesIn(entry));
      else if ((isBookFile(entry.name) && !isText(entry.name)) || isAudioFile(entry.name)) files.push(await read((yes, no) => entry.file(yes, no)));
    }
  }
}

export async function droppedFiles(data) {
  // the browser forgets them after the event, so both lists are taken at once
  const files = [...data.files];
  const entries = [...(data.items ?? [])].filter((item) => item.kind === 'file').map((item) => item.webkitGetAsEntry?.());
  if (!entries.some((entry) => entry?.isDirectory)) return files;
  const found = [];
  for (const entry of entries.filter(Boolean)) {
    if (entry.isDirectory) found.push(...await filesIn(entry));
    else found.push(await read((yes, no) => entry.file(yes, no)));
  }
  return found;
}
