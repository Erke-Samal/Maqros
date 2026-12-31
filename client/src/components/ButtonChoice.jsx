// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the shape and the color of the buttons and of the messages. what is chosen is seen at once in the example
import { t } from '../i18n/index.js';
import { isComputer } from '../utils/device.js';
import Icon from './Icon.jsx';

const SHAPES = [['round', 'Round'], ['soft', 'Soft corners'], ['square', 'Straight']];
const CLEAR = [['auto', 'Like the theme'], ['solid', 'Not clear'], ['glass', 'Like glass'], ['clear', 'Clear']];
const COLORS = ['#2f3a56', '#3f6f5f', '#8a5a44', '#7b4b75', '#c2873a', '#1f1f23'];

export default function ButtonChoice({ look, onLook }) {
  const own = look.tone.startsWith('#');
  const set = (tone) => onLook({ ...look, tone });
  return (
    <>
      <div className="button-sample" aria-hidden="true">
        <span className="bubble"><Icon name="bookmark" /></span>
        <span className="bubble"><Icon name="list" /></span>
        <span className="toast-sample"><i><Icon name="bookmark" size={16} filled /></i>{t('Bookmark added')}<b>{t('Undo')}</b></span>
        <span className="btn">{t('A button')}</span>
        <span className="btn btn-primary">{t('The main one')}</span>
      </div>
      {!isComputer && (
        <div className="field">
          {t('Which hand holds the phone?')}
          <div className="segmented" role="group" aria-label={t('Which hand holds the phone?')}>
            {[['left', 'Left'], ['right', 'Right']].map(([hand, name]) => <button key={hand} type="button" aria-pressed={(look.hand || 'right') === hand} onClick={() => onLook({ ...look, hand })}>{t(name)}</button>)}
          </div>
        </div>
      )}
      <div className="field">
        {t('Shape of the buttons')}
        <div className="shape-cards" role="group" aria-label={t('Shape of the buttons')}>
          {SHAPES.map(([id, name]) => (
            <button key={id} type="button" data-shape={id} aria-pressed={look.shape === id} onClick={() => onLook({ ...look, shape: id })}><i />{t(name)}</button>
          ))}
        </div>
      </div>
      {[['buttons', 'Glass of the buttons'], ['panels', 'Glass of the windows and panels']].map(([key, name]) => (
        <div key={key} className="field">
          {t(name)}
          <div className="segmented" role="group" aria-label={t(name)}>
            {CLEAR.map(([id, label]) => <button key={id} type="button" aria-pressed={look[key] === id} onClick={() => onLook({ ...look, [key]: id })}>{t(label)}</button>)}
          </div>
        </div>
      ))}
      <div className="field">
        {t('Color of the round buttons and messages')}
        <div className="tones" role="group" aria-label={t('Color of the round buttons and messages')}>
          <button type="button" aria-pressed={look.tone === 'paper'} aria-label={t('Like the paper')} title={t('Like the paper')} style={{ background: 'var(--solid)' }} onClick={() => set('paper')} />
          <button type="button" aria-pressed={look.tone === 'accent'} aria-label={t('The accent of the theme')} title={t('The accent of the theme')} style={{ background: 'var(--accent)' }} onClick={() => set('accent')} />
          {COLORS.map((color) => <button key={color} type="button" aria-pressed={look.tone === color} aria-label={color} style={{ background: color }} onClick={() => set(color)} />)}
          <label className={own && !COLORS.includes(look.tone) ? 'on' : ''} title={t('Own color')} style={own && !COLORS.includes(look.tone) ? { background: look.tone } : undefined}>
            <Icon name="plus" size={16} />
            <input type="color" aria-label={t('Own color')} value={own ? look.tone : '#5a7a9a'} onChange={(e) => set(e.target.value)} />
          </label>
        </div>
      </div>
    </>
  );
}
