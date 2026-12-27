// SPDX-License-Identifier: AGPL-3.0-or-later
// voices for reading aloud that the reader downloads. nothing is shown where there are none
import { useCallback, useEffect, useState } from 'react';
import { cancelVoice, deleteVoice, downloadVoice } from '#api/voiceApi.js';
import { useApp } from '../context/AppContext.js';
import { message, t } from '../i18n/index.js';
import { silence, speak } from '../reader/speech.js';
import { languageName } from '../reader/translator.js';
import { chooseVoice, loadVoices, pickVoice, SYSTEM } from '../reader/voices.js';

const MB = 1024 * 1024;
const LOOK_EVERY = 500;
const SAMPLES = {
  kk: 'Қайырлы күн! Мен сізге кітапты дауыстап оқып беремін.',
  ru: 'Добрый день! Я буду читать вам книги вслух.',
  en: 'Good day! I will read your books aloud.',
};

export default function OwnVoices() {
  const { confirm } = useApp();
  const [voices, setVoices] = useState([]);
  const [error, setError] = useState('');
  const loading = voices.some(({ got }) => got !== null);

  const look = useCallback(() => loadVoices().then(setVoices, (err) => setError(message(err.message))), []);
  useEffect(() => {
    look();
    return silence;
  }, [look]);
  // it goes on when the reader leaves this page and comes back
  useEffect(() => {
    if (!loading) return;
    const timer = setInterval(look, LOOK_EVERY);
    return () => clearInterval(timer);
  }, [loading, look]);

  async function run(work) {
    setError('');
    try {
      const running = work();
      look();
      await running;
    } catch (err) {
      setError(message(err.message));
    }
    look();
  }
  const listen = ({ id, lang }) => run(() => speak(SAMPLES[lang], lang, 1, { voice: id }));
  const choose = (lang, id) => {
    chooseVoice(lang, id);
    look();
  };
  const remove = ({ id, name }) => confirm({
    title: t('Delete the voice {name}?', { name: t(name) }),
    text: t('It can be downloaded again.'),
    action: t('Delete'),
    onYes: () => run(() => deleteVoice(id)),
  });

  if (!voices.length) return null;
  const size = (bytes) => Math.round(bytes / MB);
  return (
    <section className="own-voices">
      <h2>{t('Voices for reading aloud')}</h2>
      <p className="muted">{t('These voices are downloaded once from GitHub. After that they read without internet, and the text of the book stays on this device.')}</p>
      {[...new Set(voices.map(({ lang }) => lang))].map((lang) => {
        const own = voices.filter((voice) => voice.lang === lang);
        const ready = own.filter(({ has }) => has);
        return (
          <div key={lang} className="voices">
            <h3>{languageName(lang)}</h3>
            <ul>
              {own.map((voice) => (
                <li key={voice.id} className="settings-row" data-voice={voice.id}>
                  <span className="voice-name">{t(voice.name)} <small className="muted">{t('{size} MB', { size: size(voice.bytes) })} · {voice.license}</small></span>
                  {voice.has && <button type="button" className="btn btn-small" onClick={() => listen(voice)}>{t('Listen')}</button>}
                  {voice.has && <button type="button" className="btn btn-flat btn-small" onClick={() => remove(voice)}>{t('Delete')}</button>}
                  {!voice.has && voice.got === null && <button type="button" className="btn btn-small" disabled={loading} onClick={() => run(() => downloadVoice(voice.id))}>{t('Download')}</button>}
                  {!voice.has && voice.got !== null && (
                    <>
                      <progress value={voice.got} max={voice.bytes} aria-label={t('Download')} />
                      <button type="button" className="btn btn-flat btn-small" onClick={() => run(cancelVoice)}>{t('Cancel')}</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {ready.length > 0 && (
              <label className="field">
                {t('Who reads')}
                <select value={pickVoice(voices, lang) ?? SYSTEM} onChange={(e) => choose(lang, e.target.value)}>
                  {ready.map(({ id, name }) => <option key={id} value={id}>{t(name)}</option>)}
                  <option value={SYSTEM}>{t('The voice of the system')}</option>
                </select>
              </label>
            )}
          </div>
        );
      })}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
