// SPDX-License-Identifier: AGPL-3.0-or-later
// who translates words and chapters: languages on this device, DeepL with the reader's own key
import { useState } from 'react';
import { cancelLanguage, deleteLanguage, downloadLanguage, getLanguages } from '#api/languageApi.js';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { DEEPL, forgetLanguage, getChoice, saveChoice } from '../reader/ownTranslator.js';
import { languageName } from '../reader/translator.js';
import { DownloadButtons, sizeOf, useDownloads } from './Downloads.jsx';
import TranslatorKey from './TranslatorKey.jsx';

export default function Translators() {
  const { confirm } = useApp();
  const { list, error, loading, run } = useDownloads(getLanguages);
  const [hasKey, setHasKey] = useState(false);
  const [choice, setChoice] = useState(getChoice);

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
      <ul>
        {list.map((language) => (
          <li key={language.id} className="settings-row" data-language={language.id}>
            <span className="download-name">{nameOf(language)} <small className="muted">{sizeOf(language.bytes)} · MPL 2.0</small></span>
            <DownloadButtons item={language} loading={loading} onDownload={() => run(() => downloadLanguage(language.id))} onCancel={() => run(cancelLanguage)} onDelete={() => remove(language)} />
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
