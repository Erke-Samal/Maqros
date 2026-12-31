// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// is there a newer version? asked once a day, nothing about the reader is sent. the answer is only a dot at "About"
import { useSyncExternalStore } from 'react';
import { getVersion, isApp, lookForUpdate } from '#api/platform.js';

const DAY = 24 * 60 * 60 * 1000;
const OFTEN = 60 * 60 * 1000; // the program can stay open for days
const AFTER_START = 5000; // the books come first

// a clock that was moved back must not stop the questions
export const isTime = ({ auto = true, asked = 0 }, now) => auto && (now - asked >= DAY || asked > now);

// news about 0.2.0 were found by 0.1.0. after the update they are old
export const newsFor = ({ news, from }, version) => (news && from === version ? news : null);

function load() {
  try {
    return JSON.parse(localStorage.getItem('updates')) ?? {};
  } catch {
    return {};
  }
}

// info = { version, asks }, null = the site or not known yet
let state = { info: null, news: null, auto: true };
const listeners = new Set();
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function show(info) {
  const saved = load();
  state = { info, news: info?.asks ? newsFor(saved, info.version) : null, auto: saved.auto ?? true };
  listeners.forEach((listener) => listener());
}

function save(changes) {
  localStorage.setItem('updates', JSON.stringify({ ...load(), ...changes }));
  show(state.info);
}

export const useUpdates = () => useSyncExternalStore(subscribe, () => state);

export const setAuto = (auto) => save({ auto });

export async function look() {
  const news = await lookForUpdate();
  save({ news, from: state.info.version, asked: Date.now() });
  return news;
}

// without internet nothing is said, the next hour tries again
const lookQuietly = () => state.info?.asks && isTime(load(), Date.now()) && look().catch(() => {});

export function watchUpdates() {
  if (!isApp) return () => {};
  getVersion().then(show, () => {});
  const first = setTimeout(lookQuietly, AFTER_START);
  const timer = setInterval(lookQuietly, OFTEN);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
