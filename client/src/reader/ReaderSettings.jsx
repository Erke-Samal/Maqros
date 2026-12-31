// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { canKeepAwake, canTurnScreen, hasVolumeKeys } from '#api/platform.js';
import { Drawn } from '../components/Drawn.jsx';
import Icon from '../components/Icon.jsx';
import { useApp } from '../context/AppContext.js';
import { message, t } from '../i18n/index.js';
import { paperOfTheme } from '../themes.js';
import { FONTS, showFonts, shownFont } from '../utils/fonts.js';
import { isAndroid } from '../utils/device.js';
import { usePhone } from '../utils/useWide.js';
import useLeave from '../utils/useLeave.js';
import Recognizer from './Recognizer.jsx';
import Sample from './Sample.jsx';
import { hasStyle, PAPERS, STYLES } from './settings.js';

// where a drawing says more than a word, it stands over the word, see Drawn.jsx
const EXPLAINED = {
  'Line spacing': { small: 'More text on the screen', normal: 'As in most books', big: 'The eyes find the next line easier' },
  Margins: { small: 'The lines are longer', normal: 'As in most books', big: 'Narrow lines, more air' },
  Paragraphs: { book: 'As the publisher has made it', indent: 'As in a printed book', space: 'As on a web page' },
  'Text edges': { book: 'As the publisher has made it', left: 'The spaces between words are the same', justify: 'Both edges are straight' },
  Layout: { paginated: 'Pages are turned one by one', scrolled: 'The text goes down without a break', false: 'Pages are turned one by one', true: 'All pages one under another, for webtoons' },
  'Turning of the screen': { up: 'The book stands even when the phone lies on its side', side: 'The book lies on its side, for wide pages', free: 'The book turns together with the phone' },
  'Turning of pages': { slide: 'The page goes after the finger', leaf: 'The page turns around its edge, like paper', over: 'The page goes off the next one', fade: 'One page melts into the other', none: 'The next page is there at once' },
  'Where the pages go': { side: 'Swipe or tap at the left and right side', up: 'Swipe up and down, or tap at the top and the bottom' },
  'Remind me to rest': { 0: 'No reminders', 25: 'A quiet message after 25 minutes of reading', 45: 'A quiet message after 45 minutes of reading' },
  'Reading direction': { ltr: 'Comics of Europe and America', rtl: 'Manga: the next page is on the left' },
};

export function Choice({ label, value, options, onChange }) {
  const explained = EXPLAINED[label]?.[value];
  return (
    <div className="field">
      {t(label)}
      <div className="segmented" role="group" aria-label={t(label)}>
        {options.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}><Drawn of={label} name={id} />{t(text)}</button>
        ))}
      </div>
      {explained && <small className="explained">{t(explained)}</small>}
    </div>
  );
}

// my own two colors: of the paper and of the letters
function Colors({ value, onChange }) {
  return (
    <div className="hours">
      {[['bg', t('Paper color')], ['fg', t('Letters color')]].map(([key, label]) => (
        <label key={key}>
          {label}
          <input type="color" value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
        </label>
      ))}
    </div>
  );
}

function OwnFonts({ value, fonts, onChange, onAdd, onDelete }) {
  const [error, setError] = useState('');
  const [missing, setMissing] = useState('');

  async function add(files) {
    if (!files.length) return;
    setError('');
    setMissing('');
    try {
      const added = await onAdd(files);
      setMissing(added.missing);
      onChange(`own:${added.family}`);
    } catch (err) {
      setError(message(err.message));
    }
  }

  async function remove(family) {
    setError('');
    setMissing('');
    try {
      await onDelete(family);
      if (value === `own:${family}`) onChange('book');
    } catch (err) {
      setError(message(err.message));
    }
  }

  return (
    <div className="own-fonts">
      {fonts.map((family) => (
        <div key={family} className="own-font">
          <button type="button" aria-pressed={value === `own:${family}`} onClick={() => onChange(`own:${family}`)}>{family}</button>
          <button type="button" className="btn btn-flat btn-icon" aria-label={t('Delete the font {family}', { family })} title={t('Delete the font {family}', { family })} onClick={() => remove(family)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
      <label className="btn btn-small" title={t('TTF or OTF. Bold and italic files can be added together')}>
        {t('Add a font')}
        <input type="file" accept=".ttf,.otf" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} />
      </label>
      {missing && <p className="muted" role="status">{t('This font has no letters {letters}, they are drawn with another font', { letters: [...missing].join(' ') })}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

const SIZES = [['small', 'Small'], ['normal', 'Normal'], ['big', 'Big']];

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

function Hour({ label, value, hours, onChange }) {
  return (
    <label>
      {t(label)}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {hours.map((h) => <option key={h} value={h}>{h}:00</option>)}
      </select>
    </label>
  );
}

export function Papers({ settings, onChange }) {
  const { theme } = useApp();
  const ofTheme = paperOfTheme(theme);
  const set = (paper) => onChange({ ...settings, paper });
  return (
    <>
      <div className="papers" role="group" aria-label={t('Paper')}>
        <button type="button" aria-pressed={settings.paper === 'theme'} style={{ background: ofTheme.bg, color: ofTheme.fg }} onClick={() => set('theme')}>
          <span>Aa</span> {t('As in the theme')}
        </button>
        {Object.entries(PAPERS).map(([id, paper]) => (
          <button key={id} type="button" aria-pressed={settings.paper === id} style={{ background: paper.bg, color: paper.fg }} onClick={() => set(id)}>
            <span>Aa</span> {t(paper.label)}
          </button>
        ))}
        <button type="button" aria-pressed={settings.paper === 'auto'} onClick={() => set('auto')} title={t('Light by day, sepia in the evening, dark at night')}>
          <span className="paper-auto" /> {t('Auto')}
        </button>
        <button type="button" aria-pressed={settings.paper === 'own'} style={{ background: settings.colors.bg, color: settings.colors.fg }} onClick={() => set('own')}>
          <span>Aa</span> {t('My colors')}
        </button>
      </div>
      {settings.paper === 'own' && <Colors value={settings.colors} onChange={(colors) => onChange({ ...settings, colors })} />}
    </>
  );
}

const BOOK_FONTS = [['book', 'Original'], ['serif', 'Serif'], ['sans', 'Sans']];

// own = my own fonts stand here too, where the list of them is not beside
export function FontChoice({ settings, onChange, own = [] }) {
  useEffect(showFonts, []);
  const names = [...BOOK_FONTS.map(([id, label]) => [id, t(label)]), ...Object.entries(FONTS).map(([id, font]) => [id, font.name]), ...own.map((family) => [`own:${family}`, family])];
  return (
    <fieldset className="shelf-names">
      <legend>{t('Font')}</legend>
      {names.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={settings.font === id} style={{ fontFamily: shownFont(id) }} onClick={() => onChange({ ...settings, font: id })}>{name}</button>
      ))}
    </fieldset>
  );
}

// how the text of a book looks. a pdf is a picture, it has nothing of this
export function TextLook({ settings, onChange, fonts, onAddFonts, onDeleteFont }) {
  const set = (key) => (value) => onChange({ ...settings, [key]: value });
  return (
    <>
      <OwnFonts value={settings.font} fonts={fonts} onChange={set('font')} onAdd={onAddFonts} onDelete={onDeleteFont} />
      <fieldset className="shelf-names">
        <legend>{t('Text style')}</legend>
        {Object.entries(STYLES).map(([id, { label, ...style }]) => (
          <button key={id} type="button" aria-pressed={hasStyle(settings, id)} style={{ fontFamily: shownFont(style.font) }} onClick={() => onChange({ ...settings, ...style })}>{t(label)}</button>
        ))}
      </fieldset>
      <label className="switch">
        <input type="checkbox" checked={settings.bolder} onChange={(e) => set('bolder')(e.target.checked)} />
        {t('Bolder letters')}
      </label>
      <Choice label="Line spacing" value={settings.spacing} onChange={set('spacing')} options={SIZES} />
      <Choice label="Margins" value={settings.margins} onChange={set('margins')} options={SIZES} />
      <Choice label="Paragraphs" value={settings.paragraphs} onChange={set('paragraphs')} options={[['book', 'Original'], ['indent', 'First line in'], ['space', 'Space between']]} />
      <Choice label="Text edges" value={settings.align} onChange={set('align')} options={[['book', 'Original'], ['left', 'Left'], ['justify', 'Even']]} />
      {settings.align !== 'justify' && (
        <label className="switch">
          <input type="checkbox" checked={settings.hyphens} onChange={(e) => set('hyphens')(e.target.checked)} />
          {t('Divide long words')}
        </label>
      )}
      <Choice label="Layout" value={settings.flow} onChange={set('flow')} options={[['paginated', 'Pages'], ['scrolled', 'Scroll']]} />
    </>
  );
}

export function PageTurns({ habits, onHabits }) {
  const set = (key) => (value) => onHabits({ ...habits, [key]: value });
  return (
    <>
      <Choice label="Turning of pages" value={habits.pages} onChange={set('pages')} options={[['slide', 'Slide'], ['leaf', 'Leaf'], ['over', 'Over'], ['fade', 'Melt'], ['none', 'At once']]} />
      <Choice label="Where the pages go" value={habits.way} onChange={set('way')} options={[['side', 'To the side'], ['up', 'Up and down']]} />
      {habits.pages !== 'none' && <Choice label="Pace of turning" value={habits.turnPace} onChange={set('turnPace')} options={[['calm', 'Slow'], ['usual', 'Usual'], ['quick', 'Quick']]} />}
    </>
  );
}

// only a phone: the program stands still in the hand, the reader decides when it turns
export function Turning({ habits, onHabits }) {
  if (!canTurnScreen) return null;
  return <Choice label="Turning of the screen" value={habits.turn} onChange={(turn) => onHabits({ ...habits, turn })} options={[['up', 'Upright'], ['side', 'On its side'], ['free', 'As I hold it']]} />;
}

export function Rest({ settings, habits, onHabits }) {
  return (
    <>
      <label className="switch">
        <input type="checkbox" checked={habits.ruler} onChange={(e) => onHabits({ ...habits, ruler: e.target.checked })} />
        {t('Reading ruler: only a few lines are bright')}
      </label>
      {canKeepAwake && (
        <label className="switch" title={t('Before it goes out Maqros warns you')}>
          <input type="checkbox" checked={habits.awake} onChange={(e) => onHabits({ ...habits, awake: e.target.checked })} />
          {isAndroid ? t('The screen does not go out while Maqros is open') : t('The screen does not go out while I read')}
        </label>
      )}
      {canKeepAwake && habits.awake && (
        <Choice label="It may go out when nothing was pressed for" value={habits.away} onChange={(away) => onHabits({ ...habits, away })} options={[[5, '5 min'], [10, '10 min'], [30, '30 min'], [0, 'Never']]} />
      )}
      {hasVolumeKeys && (
        <label className="switch">
          <input type="checkbox" checked={habits.volume} onChange={(e) => onHabits({ ...habits, volume: e.target.checked })} />
          {t('The volume buttons turn pages. While a book is read aloud they change the sound')}
        </label>
      )}
      <Choice label="Remind me to rest" value={habits.break} onChange={(minutes) => onHabits({ ...habits, break: minutes })} options={[[0, 'Off'], [25, '25 min'], [45, '45 min']]} />
      {settings.paper === 'auto' && (
        <div className="hours">
          <Hour label="Sepia from" value={habits.evening} hours={range(15, 21)} onChange={(evening) => onHabits({ ...habits, evening, night: Math.max(evening, habits.night) })} />
          <Hour label="Dark from" value={habits.night} hours={range(19, 24).filter((h) => h >= habits.evening)} onChange={(night) => onHabits({ ...habits, night })} />
        </div>
      )}
    </>
  );
}

let wasOpen = false; // the rest of the settings stays open until the program is closed

// fixed = pdf, djvu, cbz: a picture of a page has no font or text size, only zoom
export default function ReaderSettings({ settings, onChange, onZoom, fixed, comic, onComic, isPdf, noText, recognizer, fonts, onAddFonts, onDeleteFont, habits, onHabits }) {
  const set = (key) => (value) => onChange({ ...settings, [key]: value });
  const box = useRef(null);
  const isPhone = usePhone(); // there the window lies over the text
  useLeave(box, true);
  const percent = fixed ? settings.zoom * 100 : settings.size;
  return (
    <div className="popover" ref={box}>
      {!fixed && isPhone && <Sample settings={settings} habits={habits} short />}
      <div className="field">
        {fixed ? t('Zoom') : t('Text size')}
        <div className="stepper">
          <button type="button" className="btn btn-small" onClick={() => onZoom(-1)} aria-label={fixed ? t('Zoom out') : t('Smaller text')}>−</button>
          <output>{Number.isFinite(percent) ? `${Math.round(percent)}%` : t('Auto')}</output>
          <button type="button" className="btn btn-small" onClick={() => onZoom(1)} aria-label={fixed ? t('Zoom in') : t('Bigger text')}>+</button>
          {fixed && (
            <div className="segmented" role="group" aria-label={t('Fit')}>
              <button type="button" aria-pressed={settings.zoom === 'fit-page'} onClick={() => set('zoom')('fit-page')}>{t('Page')}</button>
              <button type="button" aria-pressed={settings.zoom === 'fit-width'} onClick={() => set('zoom')('fit-width')}>{t('Width')}</button>
            </div>
          )}
        </div>
      </div>
      {comic && (
        <>
          <Choice label="Layout" value={comic.strip} onChange={(strip) => onComic({ strip })} options={[[false, 'Pages'], [true, 'Strip']]} />
          {!comic.known && (
            <label className="switch">
              <input type="checkbox" checked={comic.on} onChange={(e) => onComic({ on: e.target.checked })} />
              {t('It is a comic or a manga')}
            </label>
          )}
          {comic.on && !comic.strip && <Choice label="Reading direction" value={comic.dir} onChange={(dir) => onComic({ dir })} options={[['ltr', 'Left to right'], ['rtl', 'Right to left']]} />}
        </>
      )}
      <Papers settings={settings} onChange={onChange} />
      {!fixed && <FontChoice settings={settings} onChange={onChange} own={fonts} />}
      {isPdf && !comic?.on && (
        <label className="switch" title={noText ? t('This PDF is a scan: it has no text, only pictures of pages') : undefined}>
          <input type="checkbox" checked={settings.asText && !noText} disabled={noText} onChange={(e) => set('asText')(e.target.checked)} />
          {noText ? t('This PDF is a scan: it has no text, only pictures of pages') : t('Fit the text to the screen')}
        </label>
      )}
      {recognizer && !comic?.on && <Recognizer {...recognizer} />}
      {fixed && (
        <label className="switch">
          <input type="checkbox" checked={settings.crop} onChange={(e) => set('crop')(e.target.checked)} />
          {t('Cut empty margins')}
        </label>
      )}
      <details className="more" open={wasOpen} onToggle={(e) => { wasOpen = e.currentTarget.open; }}>
        <summary>{t('More settings')}</summary>
        {!fixed && <TextLook settings={settings} onChange={onChange} fonts={fonts} onAddFonts={onAddFonts} onDeleteFont={onDeleteFont} />}
        {(fixed ? !comic?.strip : settings.flow === 'paginated') && (
          <>
            <Choice label={isAndroid ? 'When the screen is on its side' : 'On a wide screen'} value={settings.columns} onChange={set('columns')} options={[[1, 'One page'], [2, 'Two pages']]} />
            {window.innerWidth < window.innerHeight && <p className="muted small-hint">{canTurnScreen ? t('Two pages need a wide screen: choose “On its side” below') : t('Two pages need a wide window')}</p>}
          </>
        )}
        {(fixed ? !comic?.strip : settings.flow === 'paginated') && <PageTurns habits={habits} onHabits={onHabits} />}
        <Turning habits={habits} onHabits={onHabits} />
        <label className="switch">
          <input type="checkbox" checked={Boolean(settings.own)} onChange={(e) => set('own')(e.target.checked)} />
          {t('Only for this book')}
        </label>
        <Link to="/settings?tab=reading" className="muted">{t('All settings of reading')}</Link>
      </details>
    </div>
  );
}
