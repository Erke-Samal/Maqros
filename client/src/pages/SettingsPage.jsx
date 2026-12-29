// SPDX-License-Identifier: AGPL-3.0-or-later
// everything that can be changed, in one place. all of it is only for this device
import { PageLook, ShelfLook } from '../components/LookChoices.jsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { hasBackups } from '#api/backupApi.js';
import { hasDictionaries } from '#api/dictionaryApi.js';
import { isApp } from '#api/platform.js';
import { canTranslateChapters } from '#api/translatorApi.js';
import About from '../components/About.jsx';
import Backups from '../components/Backups.jsx';
import Updates from '../components/Updates.jsx';
import DictionariesDialog from '../components/DictionariesDialog.jsx';
import OwnVoices from '../components/OwnVoices.jsx';
import Translators from '../components/Translators.jsx';
import ThemeChoice, { ThemeEditor } from '../components/ThemeChoice.jsx';
import { KeyEditor } from '../components/KeyList.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useApp } from '../context/AppContext.js';
import { LANGUAGES, message, t } from '../i18n/index.js';
import { loadHabits, paperNow, saveHabits } from '../reader/habits.js';
import { Choice, FontChoice, Papers, Rest, TextLook } from '../reader/ReaderSettings.jsx';
import { DEFAULTS, familyOf, LINES, loadSettings, OWN_FONT, paperOf, PARAGRAPHS, saveSettings } from '../reader/settings.js';
import { getTarget, languageOptions, saveTarget } from '../reader/translator.js';
import { useFonts } from '../reader/useFonts.js';
import { deletePicture, hasPicture, LOOK, savePicture, SIZES } from '../theme.js';
import { FONTS, useFontCss } from '../utils/fonts.js';
import { getVault, setVault } from '../utils/obsidian.js';
import { useUpdates } from '../utils/updates.js';
import './settings.css';

function Select({ label, value, options, onChange }) {
  return (
    <label className="field">
      {t(label)}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

function Look({ look, onLook }) {
  const [mine, setMine] = useState(false); // is there a picture on this device
  const [error, setError] = useState('');
  const set = (key) => (value) => onLook({ ...look, [key]: value });

  useEffect(() => {
    hasPicture().then(setMine);
  }, []);

  async function choose(file) {
    if (!file) return;
    setError('');
    try {
      await savePicture(file);
      setMine(true);
      onLook({ ...look, back: 'picture' });
    } catch (err) {
      setError(message(err.message));
    }
  }

  async function remove() {
    setError('');
    try {
      await deletePicture();
      setMine(false);
      onLook({ ...look, back: 'plain' });
    } catch (err) {
      setError(message(err.message));
    }
  }

  return (
    <section>
      <ThemeChoice look={look} onLook={onLook} />
      <ThemeEditor look={look} onLook={onLook} />
      <ShelfLook look={look} onLook={onLook} />
      <PageLook look={look} onLook={onLook} />
      <label className="switch">
        <input type="checkbox" checked={look.motion} onChange={(e) => set('motion')(e.target.checked)} />
        {t('Animations')}
      </label>
      <label className="switch">
        <input type="checkbox" checked={look.eink} onChange={(e) => set('eink')(e.target.checked)} />
        {t('Electronic ink: black and white, bigger buttons, nothing moves')}
      </label>
      {mine && <Choice label="Background" value={look.back} onChange={set('back')} options={[['plain', 'Plain'], ['picture', 'My picture']]} />}
      {mine && look.back === 'picture' && (
        <Choice label="The picture is" value={look.veil} onChange={set('veil')} options={[['faint', 'Faint'], ['normal', 'Normal'], ['clear', 'Clear']]} />
      )}
      <div className="settings-row">
        <label className="btn btn-small">
          {mine ? t('Another picture') : t('Picture for the background')}
          <input type="file" accept="image/*" hidden onChange={(e) => { choose(e.target.files[0]); e.target.value = ''; }} />
        </label>
        {mine && <button type="button" className="btn btn-flat btn-small" onClick={remove}>{t('Delete the picture')}</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <Select label="Font of the program" value={look.font} onChange={set('font')} options={[['system', t('Usual')], ...Object.entries(FONTS).map(([id, { name }]) => [id, name])]} />
      <Choice label="Size of the program" value={look.size} onChange={set('size')} options={SIZES.map((size) => [size, `${size}%`])} />
    </section>
  );
}

// the test of the translations finds these texts by the word label
const TABS = [
  { id: 'look', label: 'Look' },
  { id: 'reading', label: 'Reading' },
  { id: 'keys', label: 'Keys' },
  { id: 'languages', label: 'Languages and voices' },
  { id: 'books', label: 'Books and notes' },
  { id: 'about', label: 'About' },
];

// a piece of a book with the settings of now
function Sample({ settings, habits, fonts, eink }) {
  const { theme } = useApp();
  const free = useFontCss(settings.font, OWN_FONT);
  const css = settings.font.startsWith('own:') ? fonts.get(settings.font.slice(4)) : free;
  const { bg, fg } = paperOf({ ...settings, theme, paper: eink ? 'eink' : settings.paper === 'auto' ? paperNow(habits) : settings.paper });
  const paragraph = PARAGRAPHS[settings.paragraphs]?.replaceAll(' !important', '') ?? 'margin-block: 0 0.4em;';
  return (
    <div className="sample" lang="ru" style={{ background: bg, color: fg, fontFamily: familyOf(settings.font, css) || 'serif', fontSize: `${settings.size * 0.16}px`, lineHeight: LINES[settings.spacing], textAlign: settings.align === 'justify' ? 'justify' : 'start', WebkitTextStroke: settings.bolder ? '0.022em' : undefined }}>
      <style>{`${css ?? ''}\n.sample p { ${paragraph} }`}</style>
      {/* three alphabets, so it is seen at once that a font has the letters */}
      <p lang="en">Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.</p>
      <p>Алисе наскучило сидеть с сестрой без дела на берегу реки: разок-другой она заглянула в книжку.</p>
      <p lang="kk">Әліс өзен жағасында әпкесінің қасында бос отырудан қатты жалыға бастады, ұйқысы да келіп тұрған.</p>
    </div>
  );
}

export default function SettingsPage({ look, onLook, language, onLanguage }) {
  const { confirm } = useApp();
  const { news } = useUpdates();
  const [settings, setSettings] = useState(() => loadSettings());
  const [habits, setHabits] = useState(loadHabits);
  const [target, setTarget] = useState(getTarget);
  const [vault, setVaultName] = useState(getVault);
  const [choosing, setChoosing] = useState(false);
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(({ id }) => id === params.get('tab')) ? params.get('tab') : 'look';
  const { fonts, addFonts, deleteFont } = useFonts();
  const tabs = useRef(null);
  useEffect(() => { // on a phone the row is longer than the screen
    tabs.current.querySelector('[aria-pressed="true"]').scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
  }, [tab]);

  const change = (next) => setSettings(saveSettings(next));
  const changeHabits = (next) => {
    saveHabits(next);
    setHabits(next);
  };

  return (
    <section>
      <PageHeader title={t('Settings')}>
        {(tab === 'look' || tab === 'reading') && <button
          type="button"
          className="btn btn-flat"
          onClick={() => confirm({
            title: t('Reset the look?'),
            text: t('Colors, fonts and sizes of the program and of the books become as they were at first. Your books, notes, themes, fonts and picture stay.'),
            action: t('Reset'),
            calm: true,
            onYes: () => {
              onLook({ ...LOOK, own: look.own });
              change(DEFAULTS);
            },
          })}
        >
          {t('Reset the look')}
        </button>}
      </PageHeader>
      <div className="tabs" ref={tabs} role="group" aria-label={t('Settings')}>
        {TABS.map(({ id, label }) => <button key={id} type="button" className={id === 'keys' ? 'for-keys' : undefined} aria-pressed={tab === id} onClick={() => setParams({ tab: id }, { replace: true })}>{t(label)}{id === 'about' && news && <i className="news-dot" role="img" aria-label={t('A new version is out')} />}</button>)}
      </div>
      <div className="settings">
        {tab === 'look' && <Look look={look} onLook={onLook} />}

        {tab === 'reading' && (
          <>
            <section>
              <p className="muted">{t('For all books. A book can also have its own settings: open it and choose “Only for this book”.')}</p>
              <Sample settings={settings} habits={habits} fonts={fonts} eink={look.eink} />
              <Papers settings={settings} onChange={change} />
              <label className="field">
                <span>{t('Text size')} <output className="muted">{settings.size}%</output></span>
                <input type="range" min="70" max="200" step="10" value={settings.size} onChange={(e) => change({ ...settings, size: Number(e.target.value) })} />
              </label>
              <FontChoice settings={settings} onChange={change} />
              <TextLook settings={settings} onChange={change} fonts={[...fonts.keys()]} onAddFonts={addFonts} onDeleteFont={deleteFont} />
              <Choice label="On a wide screen" value={settings.columns} onChange={(columns) => change({ ...settings, columns })} options={[[1, 'One page'], [2, 'Two pages']]} />
              <label className="switch">
                <input type="checkbox" checked={settings.crop} onChange={(e) => change({ ...settings, crop: e.target.checked })} />
                {t('Cut empty margins of PDF, DjVu and comics')}
              </label>
              <Rest settings={settings} habits={habits} onHabits={changeHabits} />
            </section>
            <section className="for-keys">
              <h2>{t('Keys')}</h2>
              <Link to="/settings?tab=keys" className="btn btn-small">{t('See and change the keys')}</Link>
            </section>
          </>
        )}

        {tab === 'keys' && (
          <section>
            <KeyEditor />
          </section>
        )}

        {tab === 'languages' && (
          <>
            <section>
              <h2>{t('Language')}</h2>
              <Select label="Language of the program" value={language} onChange={onLanguage} options={Object.entries(LANGUAGES)} />
              <Select label="Translate words into" value={target} onChange={(code) => { saveTarget(code); setTarget(code); }} options={languageOptions()} />
            </section>
            <OwnVoices />
            {canTranslateChapters && <Translators />}
          </>
        )}

        {tab === 'books' && (
          <>
            <section>
              {isApp && (
                <div className="settings-row">
                  <Link to="/library" state={{ folder: true }} className="btn btn-small">{t('Books folder, sync, calibre')}</Link>
                  {hasDictionaries && <button type="button" className="btn btn-small" onClick={() => setChoosing(true)}>{t('Dictionaries')}</button>}
                  <Link to="/catalogs" className="btn btn-small">{t('Catalogs')}</Link>
                </div>
              )}
              <label className="field">
                {t('Obsidian vault')}
                <input value={vault} placeholder={t('Name of the vault, empty = the last one')} onChange={(e) => { setVaultName(e.target.value); setVault(e.target.value); }} />
              </label>
            </section>
            {hasBackups && <Backups />}
          </>
        )}

        {tab === 'about' && (
          <section>
            <h2>Maqros</h2>
            <Updates />
            <About />
          </section>
        )}
      </div>
      {choosing && <DictionariesDialog onClose={() => setChoosing(false)} />}
    </section>
  );
}
