import { PAPERS } from './settings.js';

function Choice({ label, value, options, onChange }) {
  return (
    <div className="field">
      {label}
      <div className="segmented" role="group" aria-label={label}>
        {options.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

const SIZES = [['small', 'Small'], ['normal', 'Normal'], ['big', 'Big']];

const KEYS = [
  ['← →  Space', 'turn pages'],
  ['Ctrl F', 'find in the book'],
  ['+  −', 'zoom or text size'],
  ['B', 'bookmark'],
  ['F', 'only the book'],
];

// fixed = pdf, djvu, cbz: a picture of a page has no font or text size, only zoom
export default function ReaderSettings({ settings, onChange, onZoom, fixed }) {
  const set = (key) => (value) => onChange({ ...settings, [key]: value });
  const percent = fixed ? settings.zoom * 100 : settings.size;
  return (
    <div className="popover">
      <div className="papers" role="group" aria-label="Paper">
        {Object.entries(PAPERS).map(([id, paper]) => (
          <button key={id} type="button" aria-pressed={settings.paper === id} style={{ background: paper.bg, color: paper.fg }} onClick={() => set('paper')(id)}>
            <span>Aa</span> {paper.label}
          </button>
        ))}
      </div>
      <div className="field">
        {fixed ? 'Zoom' : 'Text size'}
        <div className="stepper">
          <button type="button" className="btn btn-small" onClick={() => onZoom(-1)} aria-label={fixed ? 'Zoom out' : 'Smaller text'}>−</button>
          <output>{Number.isFinite(percent) ? `${Math.round(percent)}%` : 'Auto'}</output>
          <button type="button" className="btn btn-small" onClick={() => onZoom(1)} aria-label={fixed ? 'Zoom in' : 'Bigger text'}>+</button>
          {fixed && (
            <div className="segmented" role="group" aria-label="Fit">
              <button type="button" aria-pressed={settings.zoom === 'fit-page'} onClick={() => set('zoom')('fit-page')}>Page</button>
              <button type="button" aria-pressed={settings.zoom === 'fit-width'} onClick={() => set('zoom')('fit-width')}>Width</button>
            </div>
          )}
        </div>
      </div>
      {!fixed && (
        <>
          <Choice label="Font" value={settings.font} onChange={set('font')} options={[['book', 'Original'], ['serif', 'Serif'], ['sans', 'Sans']]} />
          <Choice label="Line spacing" value={settings.spacing} onChange={set('spacing')} options={SIZES} />
          <Choice label="Margins" value={settings.margins} onChange={set('margins')} options={SIZES} />
          <Choice label="Layout" value={settings.flow} onChange={set('flow')} options={[['paginated', 'Pages'], ['scrolled', 'Scroll']]} />
        </>
      )}
      {(fixed || settings.flow === 'paginated') && (
        <Choice label="On a wide screen" value={settings.columns} onChange={set('columns')} options={[[1, 'One page'], [2, 'Two pages']]} />
      )}
      <dl className="keys">
        {KEYS.map(([key, what]) => (
          <div key={key}><dt><kbd>{key}</kbd></dt><dd>{what}</dd></div>
        ))}
      </dl>
    </div>
  );
}
