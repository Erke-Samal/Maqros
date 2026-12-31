// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef } from 'react';
import { onVolume } from '#api/platform.js';

// while `on`, the volume buttons of the phone turn pages: down = 1, up = -1. otherwise they change the sound
export function useVolumeKeys(on, turn) {
  const latest = useRef(turn);
  latest.current = turn;
  useEffect(() => (on ? onVolume((direction) => latest.current(direction)) : undefined), [on]);
}
