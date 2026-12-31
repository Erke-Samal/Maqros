// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// paints the edges of glass windows beside the page, see lens.js
import { drawRim, sizeOf } from './lens.js';

onmessage = async ({ data: { id, job } }) => {
  const file = await drawRim(new OffscreenCanvas(...sizeOf(job)), job).catch(() => null);
  postMessage({ id, file });
};
