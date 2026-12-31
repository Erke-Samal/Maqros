// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { HttpError } from "../HttpError.js";

// "/abc", "1.5" or a number that doesn't fit INT -> 400 instead of a postgres error
export function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    throw new HttpError(400, "id must be a positive number");
  }
  return id;
}
