// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { message as translated } from '../i18n/index.js';

// error with a status like in http and what is wrong with every field ({ fields: { title: '...' } })
export class ApiError extends Error {
  constructor(message, status, fields) {
    super(translated(message));
    this.status = status;
    this.fields = Object.fromEntries(Object.entries(fields || {}).map(([name, text]) => [name, translated(text)]));
  }
}
