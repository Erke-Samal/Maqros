// SPDX-License-Identifier: AGPL-3.0-or-later
// error with a status like in http and what is wrong with every field ({ fields: { title: '...' } })
export class ApiError extends Error {
  constructor(message, status, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}
