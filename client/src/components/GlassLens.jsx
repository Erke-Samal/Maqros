// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect } from 'react';
import { watchGlass } from '../utils/glass.js';

// is in the page only while the theme is a glass one, see utils/glass.js
export default function GlassLens() {
  useEffect(watchGlass, []);
  return null;
}
