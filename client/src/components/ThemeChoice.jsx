// SPDX-License-Identifier: AGPL-3.0-or-later
// the themes, each one is a small window of the program in its own colors
import { useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { ownFrom, removeOwn, shownId, themeById, withTheme } from '../theme.js';
import { derive, glowsOf, isDarkTheme, THEMES } from '../themes.js';
import { contrast, mix, reach } from '../utils/colors.js';
import Icon from './Icon.jsx';

const nameOf = (theme) => (theme.label ? t(theme.label) : theme.name || t('My theme'));

function Card({ theme, on, onPick }) {
  const { vars } = derive(theme);
  const [one, two, three] = glowsOf(theme).map((glow) => mix(theme.bg, glow, isDarkTheme(theme) ? 0.8 : 0.45));
  const background = theme.glass ? `radial-gradient(circle at 12% 20%, ${one}, transparent 55%), radial-gradient(circle at 92% 12%, ${two}, transparent 55%), radial-gradient(circle at 70% 105%, ${three}, transparent 60%), ${theme.bg}` : theme.bg;
  return (
    <button type="button" className="theme-card" aria-pressed={on} onClick={onPick}>
      <span className="theme-picture" aria-hidden="true" style={{ ...vars, background }}>
        <i className="theme-side"><s /><s /><s /></i>
        <b>{t('Library')}</b>
        <i className="theme-books"><s /><s /><s /></i>
        <u />
      </span>
      <span className="theme-name">{nameOf(theme)}{on && <Icon name="check" size={16} />}</span>
    </button>
  );
}

// part = which theme is chosen now: 'theme' or 'night'
export default function ThemeChoice({ look, onLook }) {
  const [part, setPart] = useState(() => (look.auto && shownId(look) === look.night ? 'night' : 'theme'));
  const chosen = look.auto ? look[part] : look.theme;
  const pick = (id) => onLook(look.auto ? { ...look, [part]: id } : { ...look, theme: id });
  const all = [...Object.entries(THEMES).map(([id, theme]) => ({ id, ...theme })), ...look.own];
  return (
    <>
      <label className="switch">
        <input type="checkbox" checked={look.auto} onChange={(e) => onLook({ ...look, auto: e.target.checked })} />
        {t('Like the system: one theme for the day, another one for the night')}
      </label>
      {look.auto && (
        <div className="segmented" role="group" aria-label={t('Which theme to choose')}>
          <button type="button" aria-pressed={part === 'theme'} onClick={() => setPart('theme')}><Icon name="sun" size={16} /> {t('For the day')}</button>
          <button type="button" aria-pressed={part === 'night'} onClick={() => setPart('night')}><Icon name="moon" size={16} /> {t('For the night')}</button>
        </div>
      )}
      <div className="theme-cards" role="group" aria-label={t('Theme')}>
        {all.map((theme) => <Card key={theme.id} theme={theme} on={chosen === theme.id} onPick={() => pick(theme.id)} />)}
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
  const id = shownId(look);
  const theme = look.own.find((one) => one.id === id);
  if (!theme) {
    return <button type="button" className="btn" onClick={() => onLook(ownFrom(look, t('My theme')))}><Icon name="edit" size={16} /> {t('Make my own theme from this one')}</button>;
  }
  // the clouds of a copied theme belong to its old colors
  const set = (more) => onLook({ ...look, own: look.own.map((one) => (one.id === id ? { ...one, ...more, ...((more.accent || more.bg) && { glows: undefined }) } : one)) });
  const paleText = contrast(theme.text, theme.bg) < 4.5;
  const paleAccent = contrast(theme.accent, theme.bg) < 3;
  function remove() {
    onLook(removeOwn(look, id));
    toast(t('The theme is deleted'), { label: t('Undo'), onClick: () => onLook(withTheme(look, id)) });
  }
  return (
    <div className="theme-editor">
      <label className="field">{t('Name of the theme')}<input value={theme.name} maxLength={40} placeholder={nameOf(themeById(look, id))} onChange={(e) => set({ name: e.target.value })} /></label>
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
