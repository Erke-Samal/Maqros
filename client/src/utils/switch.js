// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// something of the system that is on or off. turn(on, lost) does it and may take time: two turns at once could end
// in the wrong order, so the next one waits, and only the last wish counts. lost() = the system took it back by itself
// a refusal is not an error for the reader, the next call tries again
export function createSwitch(turn) {
  let wanted = false;
  let now = false;
  let busy = false;
  return async (on) => {
    wanted = on;
    if (busy) return;
    busy = true;
    try {
      while (now !== wanted) {
        const next = wanted;
        await turn(next, () => { now = false; });
        now = next;
      }
    } catch { /* not allowed now */ } finally {
      busy = false;
    }
  };
}

let lock = null;
// a hidden window loses the lock, and WebKit gives the first one only after a press
export const keepPageLit = createSwitch(async (on, lost) => {
  if (!on) return lock?.release();
  lock = await navigator.wakeLock.request('screen');
  lock.addEventListener('release', lost);
});
