// SPDX-License-Identifier: AGPL-3.0-or-later
// where the reader takes the file of a book from: the disk. a big pdf comes in pieces, only what is on the screen
import { ask } from './client.js';
import { fileNameFor } from '../../utils/bookFiles.js';
import { fileInPieces } from '../../utils/pieces.js';

const BIG_PDF = 4 * 1024 * 1024; // a smaller file comes at once anyway
const KEEP_BLOCKS = 64; // 16 MB. the disk is near, there is no need to keep the whole book

export async function openBookFile({ id, format, sizeBytes }) {
  const name = fileNameFor(format);
  const readPiece = (from, to) => ask('read_part', { id, from, to });
  if (format === 'pdf' && sizeBytes > BIG_PDF) return fileInPieces({ name, size: sizeBytes, readPiece, keep: KEEP_BLOCKS }).file;
  return new File([await readPiece(0, sizeBytes)], name);
}
