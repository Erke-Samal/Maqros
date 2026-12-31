// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// where the reader takes the file of a book from: the disk
import { ask, openFile } from './client.js';
import { fileNameFor } from '../../utils/bookFiles.js';

export const openBookFile = ({ id, format, sizeBytes }) =>
  openFile(fileNameFor(format), sizeBytes, (from, to) => ask('read_part', { id, from, to }));
