// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the rules of the player of audiobooks, without React.
// sound = <audio>, history = { load(id), save(id, list) }, gains = { load(id), save(id, gain) }, loud = see loud.js.
// a listener gets every new state. state.lost = the error has stopped a sound, so the reader must hear why
import { localDay } from '../utils/day.js';
import { chapterAt, chaptersOf, goBack as earlier, lengthOf, parsePlace, placeAt, placeText, progressAt, pushPlace, rewindAfter, totalAt } from './timeline.js';

export const SPEEDS = { least: 0.5, most: 3 };
const SAVE_EVERY = 10_000;
const SEND_EVERY = 60; // seconds of listening
const MOST_AT_ONCE = 120; // the core takes no more
const FADE = 20; // the last seconds of the timer
const STILL_AWAKE = 10 * 60_000; // who presses play so soon after the timer has not slept
const BIG_JUMP = 60;
const NOTHING = { book: null, audio: null, place: { part: 0, seconds: 0 }, playing: false, speed: 1, gain: 1, timer: 0, error: null, lost: false, back: null, history: [] };

const noGains = { load: () => 1, save() {} };
const isGone = (error) => error?.status === 404;

const plain = (sound) => ({ setGain() {}, setVolume(volume) { sound.volume = volume; } });

export function createControl({ sound, api, now = Date.now, history, gains = noGains, loud = plain(sound) }) {
  let state = NOTHING;
  const listeners = new Set();
  let turn = 0; // grows with every start and stop: an answer that comes too late is thrown away
  let loads = 0;
  let part = null; // the file inside the <audio>
  let ready = false; // it knows its length and stands at the right second
  let pausedAt = null;
  let saved = { text: null, at: 0 };
  let saveAt = 0;
  let last = null; // { at, seconds } of the event before, null = it does not play yet
  let heard = 0; // seconds that are not sent yet
  let sinceJump = 0;
  let jumps = 0;
  let looking = null; // one look at the other devices for all who ask at the same time
  let sleep = { value: 0, left: 0, endedAt: -Infinity, was: 0 };

  function set(change) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  const isBook = (id) => state.book?.id === id;
  const total = () => totalAt(state.audio, state.place);

  async function save() {
    const { book, audio, place } = state;
    if (!book) return;
    const text = placeText(place);
    saved = { text, at: now() };
    saveAt = now() + SAVE_EVERY;
    try {
      await api.saveProgress(book.id, text, progressAt(audio, place));
    } catch (error) {
      if (isGone(error) && isBook(book.id)) forget(); // it was deleted. anything else: the next save tries again
    }
  }

  function send() {
    const { book } = state;
    while (book && heard >= 1) {
      const whole = Math.min(Math.floor(heard), MOST_AT_ONCE);
      heard -= whole;
      // the statistics are not worth a message, like in useReadingTime
      Promise.resolve(api.addListening(book.id, localDay(new Date(now())), whole)).catch(() => {});
    }
  }

  function remember() {
    const list = pushPlace(state.history, { place: placeText(state.place), at: now() });
    history.save(state.book.id, list);
    set({ history: list });
  }

  function empty() {
    loads += 1;
    part = null;
    ready = false;
    last = null;
    sound.pause();
    sound.removeAttribute('src');
    sound.load();
  }

  function forget() {
    turn += 1;
    heard = 0;
    sleep = { value: 0, left: 0, endedAt: -Infinity, was: 0 };
    set(NOTHING);
    empty();
  }

  // the state is changed first, so the 'pause' of the <audio> finds nothing to do
  function rest(change) {
    turn += 1;
    pausedAt = now();
    last = null;
    set({ playing: false, ...change });
    sound.pause();
    loud.setVolume(1);
    remember();
    send();
    return save();
  }

  async function fail(error) {
    turn += 1;
    const { book, place } = state;
    let why = error;
    // <audio> does not say what is wrong, the core does
    if (!why) await api.audioUrl(book.id, place.part).catch((reason) => { why = reason; });
    if (!isBook(book.id)) return;
    pausedAt = now();
    send();
    empty();
    set({ playing: false, error: why?.status === 404 || why?.status === 410 ? 'gone' : 'broken', lost: true });
  }

  // puts the sound to the place of the state. what it was doing goes on
  async function follow() {
    last = null;
    const { book, place } = state;
    if (part === place.part && ready) {
      sound.currentTime = place.seconds;
      if (state.playing) last = { at: now(), seconds: place.seconds };
      return;
    }
    if (part === place.part) return; // its metadata is on the way, begin() takes the place of that moment
    part = place.part;
    ready = false;
    loads += 1;
    const mine = loads;
    try {
      const url = await api.audioUrl(book.id, place.part);
      if (mine === loads) sound.src = url; // also after a pause, the next press needs it
    } catch (error) {
      if (mine === loads) await fail(error);
    }
  }

  function begin() {
    if (part === null || !state.book) return;
    ready = true;
    learnLength();
    sound.preservesPitch = true;
    sound.playbackRate = state.speed; // a new file forgets it
    sound.currentTime = state.place.seconds;
    if (state.playing) run();
  }

  function learnLength() {
    const { audio, book } = state;
    const seconds = sound.duration;
    if (!ready || !Number.isFinite(seconds) || seconds <= 0 || Math.abs(seconds - audio.parts[part].seconds) < 1) return;
    set({ audio: { ...audio, parts: audio.parts.map((one, i) => (i === part ? { ...one, seconds } : one)) } });
    Promise.resolve(api.setPartSeconds(book.id, part, seconds)).catch(() => {});
  }

  function run() {
    const mine = turn;
    last = { at: now(), seconds: state.place.seconds };
    // an AbortError is our own pause
    Promise.resolve(sound.play()).catch((error) => { if (mine === turn && error?.name !== 'AbortError') fail(); });
  }

  // another device could go on, or bring the files. false = this book is not here any more
  async function look() {
    const { book } = state;
    const before = jumps;
    try {
      const [{ position }, { listenedAt, here }] = await Promise.all([api.getEbook(book.id), api.getAudio(book.id)]);
      if (!isBook(book.id)) return false;
      if (here && state.error === 'gone') set({ error: null, lost: false });
      const isNew = position && position !== saved.text && listenedAt > saved.at;
      // a place that was chosen here meanwhile is newer
      if (isNew && before === jumps) {
        saved = { text: position, at: listenedAt };
        set({ place: parsePlace(position) });
      }
    } catch (error) {
      if (!isGone(error)) return isBook(book.id);
      if (isBook(book.id)) forget();
      return false;
    }
    return true;
  }

  function lookOnce() {
    const { id } = state.book;
    if (looking?.id === id) return looking.answer;
    const mine = { id, answer: look().finally(() => { if (looking === mine) looking = null; }) };
    looking = mine;
    return mine.answer;
  }

  // after a silence the place can be an old one
  const catchUp = async () => pausedAt === null || now() - pausedAt < 60_000 || lookOnce();

  const refresh = async () => { if (state.book && !state.playing) await lookOnce(); };

  async function play() {
    if (!state.book || state.playing) return;
    turn += 1;
    const mine = turn;
    set({ playing: true, error: null, lost: false });
    if (!await catchUp() || mine !== turn) return;
    jumps += 1; // an answer that comes later does not move the sound
    const { audio } = state;
    const wakes = now() - sleep.endedAt < STILL_AWAKE;
    const back = Math.max(pausedAt === null ? 0 : rewindAfter(now() - pausedAt), wakes ? 30 : 0);
    if (total() >= lengthOf(audio) - 0.5) set({ place: { part: 0, seconds: 0 } });
    else if (back) set({ place: earlier(audio, state.place, back) });
    if (wakes) setTimer(sleep.was);
    sleep.endedAt = -Infinity;
    pausedAt = null;
    saveAt = now() + SAVE_EVERY;
    loud.setVolume(1);
    remember();
    await follow();
    if (mine === turn && ready && state.playing) run();
  }

  const pause = async () => { if (state.playing) await rest(); };

  // seconds from the start of the book
  async function seek(to) {
    if (!state.book) return;
    const from = total();
    const place = placeAt(state.audio, to);
    const isBig = Math.abs(totalAt(state.audio, place) - from) > BIG_JUMP;
    sinceJump = 0;
    jumps += 1;
    if (isBig && state.playing) remember();
    set({ place, back: state.back ?? (isBig ? from : null) });
    if (!state.playing) pausedAt = now(); // this place is chosen, it needs no rewind
    sleep.endedAt = -Infinity;
    if (state.playing || part !== null) await follow();
    await save();
  }

  async function goBack() {
    const { back } = state;
    if (back === null) return;
    await seek(back);
    set({ back: null });
  }

  async function skip(seconds) {
    if (state.book && await catchUp()) await seek(total() + seconds);
  }

  async function chapter(step) {
    if (!state.book || !await catchUp()) return;
    const chapters = chaptersOf(state.audio);
    const { index, from } = chapterAt(state.audio, state.place);
    if (step > 0 && !chapters[index + 1]) return;
    if (step > 0) await seek(chapters[index + 1].from);
    else await seek(total() - from > 3 ? from : chapters[Math.max(0, index - 1)].from);
  }

  function setTimer(value) {
    sleep = { value, left: Number(value) * 60 || 0, endedAt: -Infinity, was: value };
    loud.setVolume(1);
    set({ timer: value });
  }

  function fallAsleep(place) {
    const { was } = sleep;
    sleep = { value: 0, left: 0, endedAt: now(), was };
    rest({ timer: 0, place });
  }

  // the place is new, the seconds are what has passed on the clock. true = the timer has stopped the sound
  function countSleep(seconds, before) {
    if (sleep.value === 'chapter') {
      const { to } = chapterAt(state.audio, before);
      // the end of the book is not a timer
      if (total() < to - 0.01 || to >= lengthOf(state.audio)) return false;
      fallAsleep(placeAt(state.audio, to));
      return true;
    }
    if (!sleep.value) return false;
    sleep.left -= seconds;
    if (sleep.left <= 0) {
      fallAsleep(state.place);
      return true;
    }
    loud.setVolume(Math.min(1, sleep.left / FADE));
    const minutes = Math.ceil(sleep.left / 60);
    if (minutes !== state.timer) set({ timer: minutes });
    return false;
  }

  function onTime() {
    if (!state.playing || !ready || sound.paused) return;
    const at = now();
    const seconds = sound.currentTime;
    // the clock runs also when the computer sleeps, and the recording also in a jump. both together do not lie
    const passed = last ? Math.max(0, Math.min((at - last.at) / 1000, (seconds - last.seconds) / state.speed)) : 0;
    const before = state.place;
    last = { at, seconds };
    heard += passed;
    sinceJump += passed;
    set({ place: { part, seconds }, ...(state.back !== null && sinceJump > BIG_JUMP && { back: null }) });
    if (countSleep(passed, before)) return;
    if (heard >= SEND_EVERY) send();
    if (at >= saveAt) save();
  }

  function onEnd() {
    if (!state.playing || !ready) return;
    const { audio } = state;
    const before = state.place;
    if (part === audio.parts.length - 1) {
      sleep = { value: 0, left: 0, endedAt: -Infinity, was: 0 };
      rest({ timer: 0, place: { part, seconds: audio.parts[part].seconds } });
      return;
    }
    const next = { part: part + 1, seconds: 0 };
    const isBorder = chapterAt(audio, before).to <= totalAt(audio, next) + 0.01;
    if (sleep.value === 'chapter' && isBorder) {
      fallAsleep(next);
      return;
    }
    set({ place: next });
    follow();
  }

  sound.addEventListener('loadedmetadata', begin);
  sound.addEventListener('durationchange', learnLength);
  sound.addEventListener('timeupdate', onTime);
  sound.addEventListener('ended', onEnd);
  sound.addEventListener('error', () => { if (part !== null && state.book) fail(); });
  // somebody else has stopped it: a call, headphones that were taken off
  sound.addEventListener('pause', () => { if (state.playing && ready && !sound.ended) rest(); });
  // and it goes on by itself after the call
  sound.addEventListener('play', () => { if (!state.playing && ready && !sound.paused) play(); });

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    // the button starts it, not the opening. at = '3:125.4', otherwise where the reader has stopped
    async open(book, at) {
      if (isBook(book.id)) {
        await refresh();
        if (at) await seek(totalAt(state.audio, parsePlace(at)));
        return;
      }
      const audio = await api.getAudio(book.id);
      if (state.playing) await rest();
      if (state.book) forget();
      const place = placeAt(audio, totalAt(audio, parsePlace(at ?? book.position)));
      pausedAt = at ? null : audio.listenedAt;
      saved = { text: book.position, at: audio.listenedAt ?? 0 };
      const gain = gains.load(book.id);
      loud.setGain(gain);
      set({ ...NOTHING, book, audio, place, gain, speed: audio.speed, error: audio.here ? null : 'gone', history: history.load(book.id) });
    },
    play,
    pause,
    toggle: () => (state.playing ? pause() : play()),
    refresh,
    skip,
    chapter,
    seek,
    goBack,
    async setSpeed(speed) {
      if (!state.book) return;
      const right = Math.min(SPEEDS.most, Math.max(SPEEDS.least, Math.round(speed * 100) / 100));
      sound.playbackRate = right;
      set({ speed: right });
      await api.setAudioSpeed(state.book.id, right);
    },
    setGain(gain) {
      if (!state.book) return;
      loud.setGain(gain);
      gains.save(state.book.id, gain);
      set({ gain });
    },
    setTimer,
    async stop() {
      if (state.playing) await rest();
      else send();
      forget();
    },
    // the window closes
    leave() {
      if (!state.playing) return;
      send();
      save();
    },
  };
}
