// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what can not be written on the sheet itself: a footnote, a link, a formula, the words under a picture
import { useEffect, useRef, useState } from 'react';
import Dialog from '../components/Dialog.jsx';
import { t } from '../i18n/index.js';
import { goodFormula, loadMath, math } from './editor.js';
import { isLink } from './schema.js';

const ASKS = {
  footnote: { title: 'Footnote', field: 'text', label: 'Text of the note' },
  link: { title: 'Link', field: 'href', label: 'Address' },
  picture: { title: 'Picture', field: 'caption', label: 'Words under the picture' },
  formula: { title: 'Formula', field: 'tex', label: 'Formula in TeX' },
};
const SAMPLES = [['a/b', '\\frac{a}{b}'], ['√', '\\sqrt{x}'], ['x²', 'x^{2}'], ['xᵢ', 'x_{i}'], ['∑', '\\sum_{i=1}^{n}'], ['∫', '\\int_{a}^{b}'], ['≤', '\\le '], ['→', '\\to '], ['α', '\\alpha '], ['π', '\\pi '], ['∞', '\\infty ']];

const toLink = (text) => (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(text) ? `mailto:${text}` : /^[a-z]+:/i.test(text) ? text : `https://${text}`);

// attrs = of the one that is changed, old = it is in the text already. onDone(attrs, big)
export default function AskDialog({ what, attrs = {}, old, onDone, onDelete, onClose }) {
  const isFormula = what === 'formula' || what === 'small_formula';
  const { title, field, label } = ASKS[isFormula ? 'formula' : what];
  const [text, setText] = useState(attrs[field] ?? '');
  const [big, setBig] = useState(what === 'formula');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const input = useRef(null);
  useEffect(() => {
    input.current.focus();
    if (isFormula) loadMath().then(() => setReady(true), () => setError(t('Could not load {what}', { what: t('Formula') })));
  }, [isFormula]);

  const last = useRef(''); // while a command is only half written, the picture of the formula stays
  if (isFormula && ready && (!text.trim() || goodFormula(text.trim()))) last.current = text.trim();
  const good = last.current;

  function done(e) {
    e.preventDefault();
    const value = text.trim();
    if (what === 'link' && value && !isLink(toLink(value))) return setError(t('This is not an address'));
    if (isFormula && value && !goodFormula(value)) return setError(t('This formula is not finished'));
    if (!value && what !== 'picture') return old ? onDelete() : onClose();
    onDone({ ...attrs, [field]: what === 'link' ? toLink(value) : value }, big);
  }

  function add(sample) {
    const { selectionStart: from, selectionEnd: to } = input.current;
    setText(text.slice(0, from) + sample + text.slice(to));
    setError('');
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(from + sample.length, from + sample.length); });
  }

  const Field = what === 'link' ? 'input' : 'textarea';
  return (
    <Dialog title={t(title)} onClose={onClose}>
      <form className="write-ask" onSubmit={done}>
        <label className="field">
          <span>{t(label)}</span>
          <Field ref={input} value={text} rows={Field === 'textarea' ? 3 : undefined} maxLength={5000} dir="auto" autoCapitalize={isFormula || what === 'link' ? 'off' : undefined} spellCheck={isFormula ? false : undefined} onChange={(e) => { setText(e.target.value); setError(''); }} />
        </label>
        {isFormula && (
          <>
            <div className="chips">{SAMPLES.map(([sign, sample]) => <button key={sign} type="button" className="chip" onClick={() => add(sample)}>{sign}</button>)}</div>
            {ready && good && <div className="write-formula" dangerouslySetInnerHTML={{ __html: math(good, big) }} />}
            <label className="check"><input type="checkbox" checked={big} onChange={(e) => setBig(e.target.checked)} /> {t('On a line of its own')}</label>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          {old && <button type="button" className="btn btn-danger" onClick={onDelete}>{t('Delete')}</button>}
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={isFormula && !ready}>{t('Done')}</button>
        </div>
      </form>
    </Dialog>
  );
}
