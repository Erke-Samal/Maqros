// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { HttpError } from "../HttpError.js";
import { parseId } from "../validators/parseId.js";

// a book or a note that must belong to the logged in user. every private route starts here
// 404 = no such row, 403 = it exists, but it is somebody else's
export async function findMine(findById, rawId, user, what) {
  const row = await findById(parseId(rawId));
  if (!row) throw new HttpError(404, `${what} not found`);
  if (row.userId !== user.id) throw new HttpError(403, `this ${what} is not yours`);
  return row;
}
