// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// how long the trash keeps things, and the messages about it
import { getGone, getThings, getTrash, getTrashDays, hasTrash, saveTrashDays } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { lastDays, oneList } from './trashList.js';

const OFTEN = 10 * 60 * 1000;
const AFTER_START = 8000; // the books come first
const TOLD = 'trash-told';

export const loadTrash = async () => oneList(...await Promise.all([getTrash(), getThings()]));

let days = 14; // 0 = it keeps everything

export async function loadDays() {
  days = await getTrashDays();
  return days;
}
export async function setDays(number) {
  await saveTrashDays(number);
  days = number;
}

// for the messages and questions about something that is being deleted
export const inTrash = (text) => (days ? `${text} · ${t('{count} days left', { count: days })}` : text);
export const howLong = () => (days ? t('After {count} days it is deleted forever.', { count: days }) : t('It stays there until you empty the trash.'));

function toldBefore() {
  try {
    return JSON.parse(localStorage.getItem(TOLD)) ?? [];
  } catch {
    return [];
  }
}

// isFree() = a message disturbs nobody now. otherwise the next time
export function watchTrash(isFree, tell) {
  if (!hasTrash) return () => {};
  loadDays().catch(() => {});
  async function look() {
    if (!isFree()) return;
    const { fresh, told } = lastDays(await loadTrash(), toldBefore()); // this also deletes what is too old
    if (!isFree()) return;
    const gone = await getGone();
    if (gone) tell(t('Deleted forever from the trash: {number}', { number: gone })); // the other message comes the next time
    else {
      localStorage.setItem(TOLD, JSON.stringify(told));
      if (fresh) tell(t('Soon deleted forever from the trash: {number}', { number: fresh }));
    }
  }
  const quietly = () => look().catch(() => {});
  const first = setTimeout(quietly, AFTER_START);
  const timer = setInterval(quietly, OFTEN);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
