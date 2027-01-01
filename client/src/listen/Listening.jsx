// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the only player of audiobooks. it lives beside the pages, so the sound goes on when the reader leaves the page
import { useEffect, useSyncExternalStore } from 'react';
import { addListening, audioUrl, getAudio, setAudioSpeed, setPartSeconds } from '#api/audioApi.js';
import { onSync } from '#api/folderApi.js';
import { getEbook, saveProgress } from '#api/libraryApi.js';
import { usePlayer } from '../reader/usePlayer.js';
import { savePlace } from '../utils/lastPlace.js';
import { createControl } from './control.js';
import { createLoud } from './loud.js';
import { bookGains, bookPlaces } from './places.js';
import { chapterAt, chapterName, lengthOf, progressAt, totalAt } from './timeline.js';

const sound = new Audio();
sound.preload = 'metadata';
sound.crossOrigin = 'anonymous'; // for loud.js

export const player = createControl({
  sound,
  history: bookPlaces,
  gains: bookGains,
  loud: createLoud(sound),
  api: { getEbook, getAudio, audioUrl, saveProgress, setPartSeconds, setAudioSpeed, addListening },
});

// the state of the player, about four times a second while it plays
export const useListening = () => useSyncExternalStore(player.subscribe, player.get);

// the shelf writes the chapter and the time that is left
function tellShelf({ book, audio, place, speed }) {
  const left = (lengthOf(audio) - totalAt(audio, place)) / speed / 60;
  savePlace(book.id, { chapter: chapterAt(audio, place).title, minutes: left, progress: progressAt(audio, place) });
}

// the panel of the system shows one chapter: on a slider for twelve hours a minute can not be seen
function inPanel({ book, audio, place, speed }) {
  const chapter = chapterAt(audio, place);
  return {
    from: chapter.from,
    shown: audio.chapters.length > 1 ? { id: book.id, title: chapterName(chapter), author: book.title } : book,
    place: { seconds: totalAt(audio, place) - chapter.from, length: chapter.to - chapter.from, rate: speed },
  };
}

export default function Listening() {
  const state = useListening();
  const { book, playing } = state;
  const { from, shown, place } = book ? inPanel(state) : {};

  const act = (what, seconds) => ({
    play: player.play,
    pause: player.pause,
    toggle: player.toggle,
    next: () => player.skip(30), // the buttons of headphones: a chapter is too far for a press by mistake
    previous: () => player.skip(-15),
    by: () => player.skip(seconds),
    to: () => player.seek(from + seconds),
    stop: player.stop,
  })[what]?.();
  usePlayer({ on: Boolean(book), playing, book: shown, act, place });

  useEffect(() => {
    document.body.append(sound); // without its own buttons it is not seen
  }, []);

  useEffect(() => onSync(player.refresh), []);

  useEffect(() => {
    if (book && !playing) tellShelf(player.get());
  }, [book, playing]);

  useEffect(() => {
    const leave = () => {
      const state = player.get();
      if (state.book) tellShelf(state);
      player.leave();
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);
  return null;
}
