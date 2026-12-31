// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// who translates words and chapters: languages on this device, DeepL with the reader's own key
import { useState } from 'react';
import { deleteLanguage, getLanguages } from '#api/languageApi.js';
import { useApp } from '../context/AppContext.js';
import { locale, t } from '../i18n/index.js';
import MissingLanguages from '../reader/MissingLanguages.jsx';
import { DEEPL, findWay, forgetLanguage, getChoice, isReady, saveChoice } from '../reader/ownTranslator.js';
import { getTarget, languageName } from '../reader/translator.js';
import { sizeOf, useDownloads } from './Downloads.jsx';
import TranslatorKey from './TranslatorKey.jsx';

export default function Translators() {
  const { confirm } = useApp();
  const { list, error, look, run } = useDownloads(getLanguages);
  const [hasKey, setHasKey] = useState(false);
  const [choice, setChoice] = useState(getChoice);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(getTarget);

  const codes = [...new Set(list.flatMap((one) => [one.from, one.to]))].sort((a, b) => languageName(a).localeCompare(languageName(b), locale()));
  const source = from || (to === 'en' ? 'ru' : 'en');
  const target = codes.includes(to) ? to : source === 'en' ? 'ru' : 'en'; // Kazakh is only in DeepL
  const way = findWay(list, source, target);
  const options = codes.map((code) => <option key={code} value={code}>{languageName(code)}</option>);

  const nameOf = ({ from, to }) => `${languageName(from)} → ${languageName(to)}`;
  const remove = (language) => confirm({
    title: t('Delete the translation {name}?', { name: nameOf(language) }),
    text: t('It can be downloaded again.'),
    action: t('Delete'),
    onYes: () => run(async () => {
      await forgetLanguage(language.id);
      await deleteLanguage(language.id);
    }),
  });

  return (
    <section className="downloads">
      <h2>{t('Translation')}</h2>
      <p className="muted">{t('These languages are downloaded once from Mozilla, the same ones as in Firefox. After that words and chapters are translated without internet, and the text stays on this device. The translation is simpler than the one of DeepL.')}</p>
      {list.length > 0 && (
        <div className="language-pair">
          <select value={source} aria-label={t('From which language')} onChange={(e) => setFrom(e.target.value)}>{options}</select>
          <span aria-hidden="true">→</span>
          <select value={target} aria-label={t('Translation language')} onChange={(e) => setTo(e.target.value)}>{options}</select>
          {isReady(way) && <small className="muted" role="status">{t('It works without internet')}</small>}
          {way && !isReady(way) && <MissingLanguages key={way.map(({ id }) => id).join()} way={way} onReady={look} />}
          {way?.length === 2 && <small className="muted">{t('Between these two the text goes through English')}</small>}
        </div>
      )}
      <ul>
        {list.filter(({ has }) => has).map((language) => (
          <li key={language.id} className="settings-row" data-language={language.id}>
            <span className="download-name">{nameOf(language)} <small className="muted">{sizeOf(language.bytes)} · MPL 2.0</small></span>
            <button type="button" className="btn btn-flat btn-small" onClick={() => remove(language)}>{t('Delete')}</button>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      <TranslatorKey onHas={setHasKey} />
      {hasKey && list.some(({ has }) => has) && (
        <label className="field">
          {t('Who translates the downloaded languages')}
          <select name="translator" value={choice} onChange={(e) => { setChoice(e.target.value); saveChoice(e.target.value); }}>
            <option value="">{t('This device')}</option>
            <option value={DEEPL}>DeepL</option>
          </select>
        </label>
      )}
    </section>
  );
}
