// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the themes, each one is a small window of the program in its own colors
import { useEffect } from 'react';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { allThemes, loadLook, MODES, ownFrom, prepareClouds, removeOwn, returnOwn, themeById, withOwn } from '../theme.js';
import { derive, glowsOf, isDarkTheme } from '../themes.js';
import { contrast, mix, reach } from '../utils/colors.js';
import Icon from './Icon.jsx';

const nameOf = (theme) => (theme.label ? t(theme.label) : theme.name || t('My theme'));

// the colors of a card are counted once: a press on one of them draws all the others again
const seen = new Map();
function varsOf(theme) {
  const key = JSON.stringify(theme);
  if (!seen.has(key)) {
    if (seen.size > 100) seen.clear();
    seen.set(key, derive(theme).vars);
  }
  return seen.get(key);
}

function Card({ theme, on, onPick }) {
  const vars = varsOf(theme);
  const [one, two, three] = glowsOf(theme).map((glow) => mix(theme.bg, glow, isDarkTheme(theme) ? 0.8 : 0.45));
  const background = theme.glass ? `radial-gradient(circle at 12% 20%, ${one}, transparent 55%), radial-gradient(circle at 92% 12%, ${two}, transparent 55%), radial-gradient(circle at 70% 105%, ${three}, transparent 60%), ${theme.bg}` : theme.bg;
  return (
    <button type="button" className="theme-card" aria-pressed={on} onClick={onPick}>
      <span className="theme-picture" aria-hidden="true" style={{ ...vars, background }}>
        <i className="theme-side"><s /><s /><s /></i>
        <i className="theme-books"><s /><s /><s /></i>
        <u />
      </span>
      <span className="theme-name">{nameOf(theme)}</span>
    </button>
  );
}

const MODE_NAMES = { light: ['Light', 'sun'], dark: ['Dark', 'moon'], auto: ['Like the system', 'halves'] };

export default function ThemeChoice({ look, onLook }) {
  const { mode, eink, back } = look;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => prepareClouds(look), [mode, eink, back]);
  return (
    <>
      <div className="segmented" role="group" aria-label={t('Light or dark')}>
        {MODES.map((mode) => (
          <button key={mode} type="button" aria-pressed={look.mode === mode} onClick={() => onLook({ ...look, mode })}>
            <Icon name={MODE_NAMES[mode][1]} size={16} /> {t(MODE_NAMES[mode][0])}
          </button>
        ))}
      </div>
      <div className="theme-cards" role="group" aria-label={t('Theme')}>
        {allThemes(look).map((theme) => <Card key={theme.id} theme={theme} on={look.theme === theme.id} onPick={() => onLook({ ...look, theme: theme.id })} />)}
      </div>
    </>
  );
}

function ColorField({ label, value, onChange }) {
  return (
    <label className="color-field">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{label}<small>{value}</small></span>
    </label>
  );
}

function Range({ label, value, unit, ...more }) {
  return <label className="field"><span>{label} <output className="muted">{value}{unit}</output></span><input type="range" value={value} {...more} /></label>;
}

// a theme of the reader changes at once, the whole program is its picture
export function ThemeEditor({ look, onLook }) {
  const { toast } = useApp();
  const id = look.theme;
  if (!look.own.some((one) => one.id === id)) {
    return <button type="button" className="btn" onClick={() => onLook(ownFrom(look, t('My theme')))}><Icon name="edit" size={16} /> {t('Make my own theme from this one')}</button>;
  }
  const theme = themeById(look, id); // the side that is seen now
  const set = (more) => onLook(withOwn(look, id, more));
  const paleText = contrast(theme.text, theme.bg) < 4.5;
  const paleAccent = contrast(theme.accent, theme.bg) < 3;
  function remove() {
    onLook(removeOwn(look, id));
    toast(t('The theme is deleted'), { icon: 'trash', label: t('Undo'), onClick: () => onLook(returnOwn(loadLook(), look, id)) });
  }
  return (
    <div className="theme-editor">
      <label className="field">{t('Name of the theme')}<input value={theme.name} maxLength={40} placeholder={t('My theme')} onChange={(e) => set({ name: e.target.value })} /></label>
      <div className="color-fields">
        <ColorField label={t('Background')} value={theme.bg} onChange={(bg) => set({ bg })} />
        <ColorField label={t('Text')} value={theme.text} onChange={(text) => set({ text })} />
        <ColorField label={t('Accent')} value={theme.accent} onChange={(accent) => set({ accent })} />
      </div>
      <p className={`theme-check${paleText || paleAccent ? ' bad' : ''}`} role="status">
        {!paleText && !paleAccent && <><Icon name="check" size={16} /> {t('Easy to read')}</>}
        {paleText && t('The text is hardly seen on the background.')} {paleAccent && t('The accent is hardly seen on the background.')}
        {(paleText || paleAccent) && (
          <button type="button" className="btn btn-small" onClick={() => set({ text: reach(theme.text, [theme.bg], 7), ...(paleAccent && { accent: reach(theme.accent, [theme.bg], 3) }) })}>{t('Fix')}</button>
        )}
      </p>
      <Range label={t('Round corners')} value={theme.r} unit=" px" min="0" max="24" onChange={(e) => set({ r: Number(e.target.value) })} />
      <Range label={t('Glass')} value={theme.glass} unit="%" min="0" max="100" step="5" onChange={(e) => set({ glass: Number(e.target.value) })} />
      <label className="switch"><input type="checkbox" checked={theme.serif} onChange={(e) => set({ serif: e.target.checked })} />{t('Titles in the font of a book')}</label>
      <div className="settings-row">
        <button type="button" className="btn btn-flat btn-small" onClick={remove}><Icon name="trash" size={16} /> {t('Delete the theme')}</button>
        <button type="button" className="btn btn-flat btn-small" onClick={() => onLook(ownFrom(look, t('My theme')))}>{t('Make a copy')}</button>
      </div>
    </div>
  );
}
