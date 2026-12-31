// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';

const MINUTES = [15, 30, 45, 60];

// value = minutes that are left, 'chapter' or 0. the list lies over the moon and is not seen until it is opened
export default function SleepTimer({ value, chapters, onChange }) {
  const minutes = (count) => t('{count} min', { count });
  const isOwn = value > 0 && !MINUTES.includes(value); // 12 minutes are left
  function choose({ target }) {
    onChange(target.value === 'chapter' ? 'chapter' : Number(target.value));
    target.blur(); // the keys belong to the book again
  }
  return (
    <label className="sleep-timer" title={t('Stop reading aloud')}>
      <Icon name="moon" size={16} />
      {value > 0 && <span>{minutes(value)}</span>}
      {value === 'chapter' && <span>{t('chapter')}</span>}
      <select aria-label={t('Stop reading aloud')} value={value} onChange={choose}>
        <option value={0}>{t('No timer')}</option>
        {isOwn && <option value={value}>{minutes(value)}</option>}
        {MINUTES.map((count) => <option key={count} value={count}>{minutes(count)}</option>)}
        {chapters && <option value="chapter">{t('At the end of the chapter')}</option>}
      </select>
    </label>
  );
}
