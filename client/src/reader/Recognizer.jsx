// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { t } from '../i18n/index.js';

// the button that reads the words of a scan, and how far it is
export default function Recognizer({ total, done, running, start, stop }) {
  return (
    <div className="recognizer">
      {running ? (
        <>
          <p role="status">{t('Reading the words: {done} of {total} pages', { done, total })}</p>
          <div className="progress"><span style={{ width: `${(done / total) * 100}%` }} /></div>
          <button type="button" className="btn btn-small" onClick={stop}>{t('Stop')}</button>
        </>
      ) : (
        <>
          <p className="muted">{t('This book is a scan. When its words are recognized, you can search, highlight and listen to it. Russian, Kazakh and English, on this device.')}</p>
          <button type="button" className="btn btn-small" onClick={start}>{done ? t('Recognize the other {count} pages', { count: total - done }) : t('Recognize the text')}</button>
        </>
      )}
    </div>
  );
}
