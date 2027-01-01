// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef } from 'react';
import { hidePlayer, onPlayer, showPlayer } from '#api/platform.js';
import { createOwner, hasJumped } from './playerOwner.js';

const owner = createOwner();

// what sounds is on the lock screen, in the panel of the system and on headphones
// act gets 'play', 'pause', 'toggle', 'next', 'previous' or 'stop', and with a place also 'by' and 'to' with seconds
// voice = it is read aloud, not an audiobook. place = { seconds, length, rate } inside the chapter, a voice has none
export function usePlayer({ on, playing, book, act, voice = false, place = null }) {
  const latest = useRef(act);
  latest.current = act;
  const me = useRef(null);
  me.current ??= { voice, act: (...order) => latest.current(...order) };
  const told = useRef(null);

  useEffect(() => {
    if (!on) return;
    const stop = onPlayer(({ what, seconds }) => owner.is(me.current) && me.current.act(what, seconds));
    return () => {
      stop();
      if (owner.leave(me.current)) hidePlayer();
    };
  }, [on]);

  const { id, title, author } = book ?? {};
  const show = () => {
    told.current = place && { ...place, playing, at: Date.now() };
    showPlayer({ id, title, author: author ?? '', playing, place });
  };

  useEffect(() => {
    if (!on || !id) return;
    if (playing || owner.isFree()) owner.take(me.current);
    if (owner.is(me.current)) show();
  }, [on, playing, id, title, author, place?.length, place?.rate]);

  useEffect(() => {
    if (on && place && told.current && owner.is(me.current) && hasJumped(told.current, place.seconds, Date.now())) show();
  });
}
