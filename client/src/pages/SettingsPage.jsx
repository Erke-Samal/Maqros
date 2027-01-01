// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// everything that can be changed, in one place. all of it is only for this device
import { PageLook, ShelfLook } from '../components/LookChoices.jsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { hasBackups } from '#api/backupApi.js';
import { hasDictionaries } from '#api/dictionaryApi.js';
import { hasTrash } from '#api/libraryApi.js';
import ButtonChoice from '../components/ButtonChoice.jsx';
import { isApp, turnScreen } from '#api/platform.js';
import { canTranslateChapters } from '#api/translatorApi.js';
import BackPicture from '../components/BackPicture.jsx';
import Icon from '../components/Icon.jsx';
import About from '../components/About.jsx';
import Backups from '../components/Backups.jsx';
import TrashSettings from '../components/TrashSettings.jsx';
import Updates from '../components/Updates.jsx';
import DictionariesDialog from '../components/DictionariesDialog.jsx';
import OwnVoices from '../components/OwnVoices.jsx';
import Translators from '../components/Translators.jsx';
import ThemeChoice, { ThemeEditor } from '../components/ThemeChoice.jsx';
import { KeyEditor } from '../components/KeyList.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useApp } from '../context/AppContext.js';
import { LANGUAGES, t } from '../i18n/index.js';
import { loadHabits, saveHabits, turnOutside } from '../reader/habits.js';
import { Choice, FontChoice, PageTurns, Papers, Rest, Styles, TextLook, Turning } from '../reader/ReaderSettings.jsx';
import Sample from '../reader/Sample.jsx';
import { DEFAULTS, loadSettings, saveSettings } from '../reader/settings.js';
import { getTarget, languageOptions, saveTarget } from '../reader/translator.js';
import { useFonts } from '../reader/useFonts.js';
import { LOOK, SIZES, themeOf } from '../theme.js';
import { isComputer } from '../utils/device.js';
import { FONTS, useFontCss } from '../utils/fonts.js';
import { usePhone } from '../utils/useWide.js';
import { getVault, setVault } from '../utils/obsidian.js';
import { useUpdates } from '../utils/updates.js';
import usePullDown from '../utils/usePullDown.js';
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

const Group = ({ title, children }) => <section><h2>{title}</h2>{children}</section>;

function Look({ look, onLook, children }) {
  const set = (key) => (value) => onLook({ ...look, [key]: value });
  return (
    <>
      <Group title={t('Theme')}>
        <ThemeChoice look={look} onLook={onLook} />
        <ThemeEditor look={look} onLook={onLook} />
      </Group>
      <Group title={t('Buttons and messages')}>
        <ButtonChoice look={look} onLook={onLook} />
      </Group>
      <Group title={t('Library and an open book')}>
        <ShelfLook look={look} onLook={onLook} />
        <PageLook look={look} onLook={onLook} />
      </Group>
      <Group title={t('Background')}>
        <BackPicture look={look} onLook={onLook} />
      </Group>
      <Group title={t('Letters and motion')}>
        <Select label="Font of the program" value={look.font} onChange={set('font')} options={[['system', t('Usual')], ...Object.entries(FONTS).map(([id, { name }]) => [id, name])]} />
        <Choice label="Size of the program" value={look.size} onChange={set('size')} options={SIZES.map((size) => [size, `${size}%`])} />
        <label className="switch">
          <input type="checkbox" checked={look.motion} onChange={(e) => set('motion')(e.target.checked)} />
          {t('Animations')}
        </label>
        <label className="switch">
          <input type="checkbox" checked={look.eink} onChange={(e) => set('eink')(e.target.checked)} />
          {t('Electronic ink: black and white, bigger buttons, nothing moves')}
        </label>
      </Group>
      {children}
    </>
  );
}

// the test of the translations finds these texts by the word label
const TABS = [
  { id: 'look', icon: 'sun', label: 'Look' },
  { id: 'reading', icon: 'library', label: 'Reading' },
  { id: 'keys', icon: 'more', label: 'Keys' },
  { id: 'languages', icon: 'translate', label: 'Languages and voices' },
  { id: 'books', icon: 'folder', label: 'Books and notes' },
  { id: 'about', icon: 'info', label: 'About' },
].filter(({ id }) => id !== 'keys' || isComputer); // a phone has no keys

// a phone has no room for all the names in a row: first the list, then a page with the way back
function Sections({ values, news }) {
  return (
    <ul className="settings settings-list">
      {TABS.map(({ id, icon, label }) => (
        <li key={id}>
          <Link to={`/settings?tab=${id}`}>
            <Icon name={icon} />
            <span>{t(label)}{values[id] && <small>{values[id]}</small>}</span>
            {id === 'about' && news && <i className="news-dot" role="img" aria-label={t('A new version is out')} />}
            <Icon name="next" size={16} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function SettingsPage({ look, onLook, language, onLanguage }) {
  const { confirm, showGuide } = useApp();
  const { news } = useUpdates();
  const [settings, setSettings] = useState(() => loadSettings());
  const [habits, setHabits] = useState(loadHabits);
  const [target, setTarget] = useState(getTarget);
  const [vault, setVaultName] = useState(getVault);
  const [choosing, setChoosing] = useState(false);
  const [params, setParams] = useSearchParams();
  const phone = usePhone();
  const asked = TABS.find(({ id }) => id === params.get('tab'))?.id;
  const tab = asked ?? (phone ? null : 'look');
  const { fonts, addFonts, deleteFont } = useFonts();
  const tabs = useRef(null);
  const pull = usePullDown();
  useEffect(() => { // in a small window the row is longer than the screen
    tabs.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
  }, [tab, phone]);

  const change = (next) => setSettings(saveSettings(next));
  const changeHabits = (next) => {
    if (next.turn !== habits.turn) turnScreen(turnOutside(next));
    saveHabits(next);
    setHabits(next);
  };

  const reset = (
    <section>
      <button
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
        <Icon name="undo" size={16} /> {t('Reset the look')}
      </button>
    </section>
  );

  if (!tab) {
    const theme = themeOf(look);
    return (
      <section key="list">
        <PageHeader title={t('Settings')} />
        <Sections news={news} values={{ look: theme.label ? t(theme.label) : theme.name || t('My theme'), reading: `${t('Text size')} ${settings.size}%`, languages: LANGUAGES[language], books: t('Sync, backups, dictionaries') }} />
      </section>
    );
  }

  return (
    <section key="one" ref={phone ? pull : undefined}>
      {phone && <Link to="/settings" data-back className="btn btn-flat btn-small book-back"><Icon name="back" size={16} /> {t('Back')}</Link>}
      <PageHeader title={phone ? t(TABS.find(({ id }) => id === tab).label) : t('Settings')} />
      {!phone && <div className="tabs" ref={tabs} role="group" aria-label={t('Settings')}>
        {TABS.map(({ id, label }) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setParams({ tab: id }, { replace: true })}>{t(label)}{id === 'about' && news && <i className="news-dot" role="img" aria-label={t('A new version is out')} />}</button>)}
      </div>}
      <div className="settings" key={tab}>
        {tab === 'look' && <Look look={look} onLook={onLook}>{reset}</Look>}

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
              <Styles settings={settings} onChange={change} />
              <FontChoice settings={settings} onChange={change} />
              <TextLook settings={settings} onChange={change} fonts={[...fonts.keys()]} onAddFonts={addFonts} onDeleteFont={deleteFont} />
            </section>
            <Group title={t('Pages and habits')}>
              <Choice label="On a wide screen" value={settings.columns} onChange={(columns) => change({ ...settings, columns })} options={[[1, 'One page'], [2, 'Two pages']]} />
              <label className="switch">
                <input type="checkbox" checked={settings.crop} onChange={(e) => change({ ...settings, crop: e.target.checked })} />
                {t('Cut empty margins of PDF, DjVu and comics')}
              </label>
              <PageTurns habits={habits} onHabits={changeHabits} />
              <Turning habits={habits} onHabits={changeHabits} />
              <Rest settings={settings} habits={habits} onHabits={changeHabits} />
            </Group>
            {isComputer && <section>
              <h2>{t('Keys')}</h2>
              <Link to="/settings?tab=keys" className="btn btn-small">{t('See and change the keys')}</Link>
            </section>}
            {reset}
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
                  <Link to="/catalogs" className="btn btn-small">{t('Find books')}</Link>
                </div>
              )}
              <label className="field">
                {t('Obsidian vault')}
                <input value={vault} placeholder={t('Name of the vault, empty = the last one')} onChange={(e) => { setVaultName(e.target.value); setVault(e.target.value); }} />
              </label>
            </section>
            {hasTrash && <TrashSettings />}
            {hasBackups && <Backups />}
          </>
        )}

        {tab === 'about' && (
          <section className="about">
            <img src="/book.svg" alt="" width="88" height="88" />
            <h2>Maqros</h2>
            <Updates />
            <div className="settings-row">
              <button type="button" className="btn" onClick={() => showGuide('lesson')}><Icon name="play" size={16} /> {t('Watch the lesson again')}</button>
              <button type="button" className="btn" onClick={() => showGuide('setup')}><Icon name="gear" size={16} /> {t('Set up the program again')}</button>
            </div>
            <About />
          </section>
        )}
      </div>
      {choosing && <DictionariesDialog onClose={() => setChoosing(false)} />}
    </section>
  );
}
