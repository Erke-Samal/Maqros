// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the buttons over the lower edge, right above the keyboard. one row, the rest is in two small panels
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import useBack from '../utils/useBack.js';
import { actions } from './editor.js';
import { SHADES } from './schema.js';

const LETTERS = [['strong', 'B', 'Bold'], ['em', 'I', 'Italic'], ['underline', 'U', 'Underlined']];
const MORE = [['strike', 'S', 'Struck through'], ['sup', 'x²', 'Raised'], ['sub', 'x₂', 'Lowered']];
const HEADS = [[0, 'Text'], [1, 'Chapter'], [2, 'Section'], [3, 'Small heading']];
const ALIGNS = [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Both edges']];

// a press on a button must not take the cursor out of the text, or the keyboard would jump
const keep = (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); };

export default function Tools({ shown, kind, onRun, onPut, onAsk, onPictures }) {
  const [panel, setPanel] = useState(''); // 'look' or 'put'
  const box = useRef(null);
  useBack(Boolean(panel), () => setPanel(''));
  useEffect(() => {
    if (!panel) return;
    const onPress = (e) => !box.current?.contains(e.target) && setPanel('');
    const onKey = (e) => e.key === 'Escape' && setPanel('');
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPress); document.removeEventListener('keydown', onKey); };
  }, [panel]);

  const letter = ([name, sign, title]) => (
    <button key={name} type="button" className={`tool letter-${name}`} aria-label={t(title)} title={t(title)} aria-pressed={Boolean(shown.marks[name])} onClick={() => onRun(actions.mark(name))}>{sign}</button>
  );
  const icon = (name, title, onClick, more) => (
    <button type="button" className="tool" aria-label={title} title={title} onClick={onClick} {...more}><Icon name={name} size={20} /></button>
  );
  const chip = (name, on, onClick, sign) => (
    <button key={name} type="button" className="chip" aria-pressed={on} onClick={onClick}>{sign && <Icon name={sign} size={16} />}{t(name)}</button>
  );
  const put = (action) => () => { setPanel(''); action(); };

  return (
    <div className="write-tools" ref={box} onPointerDown={(e) => e.pointerType === 'mouse' && keep(e)} onMouseDown={keep}>
      {panel === 'look' && (
        <div className="write-panel" role="group" aria-label={t('How it looks')}>
          <div className="chips">{HEADS.map(([level, name]) => chip(name, shown.heading === level, () => onRun(level ? actions.heading(level) : actions.text)))}</div>
          {kind === 'science' && shown.heading > 0 && <div className="chips">{chip('Without a number', shown.plain, () => onRun(actions.plain))}</div>}
          <div className="write-row">
            {MORE.map(letter)}
            <i />
            {SHADES.map((shade) => <button key={shade} type="button" className={`tool shade shade-${shade}`} aria-label={t('Marker: {name}', { name: t(shade) })} title={t('Marker: {name}', { name: t(shade) })} aria-pressed={shown.marks.marker === shade} onClick={() => onRun(actions.marker(shade))}><span /></button>)}
          </div>
          <div className="chips">
            {chip('Quote', shown.quote, () => onRun(actions.quote))}
            {chip('List', shown.list === 'bullet_list', () => onRun(actions.list('bullet_list')))}
            {chip('1, 2, 3', shown.list === 'ordered_list', () => onRun(actions.list('ordered_list')))}
          </div>
          <div className="chips">{ALIGNS.map(([side, name]) => chip(name, shown.align === side, () => onRun(actions.align(shown.align === side ? null : side))))}</div>
        </div>
      )}
      {panel === 'put' && (
        <div className="write-panel" role="group" aria-label={t('Put into the text')}>
          <div className="chips">
            <label className="chip"><Icon name="frame" size={16} />{t('Picture')}<input type="file" accept="image/*" multiple onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; setPanel(''); onPictures(files); }} /></label>
            {chip('Footnote', false, put(() => onAsk('footnote')), 'comment')}
            {chip('Link', Boolean(shown.marks.link), put(() => onAsk('link', { href: shown.marks.link })), 'link')}
            {chip('Formula', false, put(() => onAsk('formula')), 'ruler')}
            {chip('Break between parts', false, put(() => onPut('divider')), 'more')}
          </div>
        </div>
      )}
      <div className="write-bar" role="toolbar" aria-label={t('Writing tools')}>
        <button type="button" className="tool" aria-label={t('How it looks')} title={t('How it looks')} aria-expanded={panel === 'look'} onClick={() => setPanel(panel === 'look' ? '' : 'look')}>Aa</button>
        {LETTERS.map(letter)}
        {icon('plus', t('Put into the text'), () => setPanel(panel === 'put' ? '' : 'put'), { 'aria-expanded': panel === 'put' })}
        <i />
        {icon('undo', t('Undo'), () => onRun(actions.undo), { disabled: !shown.undo })}
        {icon('redo', t('Redo'), () => onRun(actions.redo), { disabled: !shown.redo })}
      </div>
    </div>
  );
}
