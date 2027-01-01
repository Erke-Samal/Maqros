// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { canKeepAwake, canSetLight, canTurnScreen, hasVolumeKeys } from '#api/platform.js';
import { Drawn, MarginsDrawing } from '../components/Drawn.jsx';
import Icon from '../components/Icon.jsx';
import { useApp } from '../context/AppContext.js';
import { locale, message, t } from '../i18n/index.js';
import { paperOfTheme } from '../themes.js';
import { FONTS, showFonts, shownFont } from '../utils/fonts.js';
import { isAndroid } from '../utils/device.js';
import { usePhone, useSheet } from '../utils/useWide.js';
import useLeave from '../utils/useLeave.js';
import Recognizer from './Recognizer.jsx';
import Sample from './Sample.jsx';
import { DEFAULTS, hasStyle, PAPERS, stepped, STYLES } from './settings.js';

// where a drawing says more than a word, it stands over the word, see Drawn.jsx
const EXPLAINED = {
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

// "− 1.55 +". a button without its onLess or onMore is at the end of the steps
function Stepper({ label, onLess, onMore, children }) {
  return (
    <div className="stepper-row" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="stepper">
        <button type="button" className="btn btn-small" disabled={!onLess} onClick={onLess} aria-label={t('Less: {what}', { what: label })}>−</button>
        <output>{children}</output>
        <button type="button" className="btn btn-small" disabled={!onMore} onClick={onMore} aria-label={t('More: {what}', { what: label })}>+</button>
      </div>
    </div>
  );
}

// the lines, the letters and the words: how far they stand from each other
function Spaces({ settings, onChange }) {
  const row = (key, label, value) => {
    const [onLess, onMore] = [-1, 1].map((way) => {
      const next = stepped(settings, key, way);
      return next === settings ? undefined : () => onChange(next);
    });
    return <Stepper label={label} onLess={onLess} onMore={onMore}>{value}</Stepper>;
  };
  return (
    <div className="steppers">
      {/* the usual step does not argue with the book when it has its own height of lines */}
      {row('spacing', t('Line spacing'), settings.spacing === DEFAULTS.spacing ? t('Auto') : settings.spacing.toLocaleString(locale()))}
      {row('letters', t('Letter spacing'), `${settings.letters}%`)}
      {row('words', t('Word spacing'), `${settings.words}%`)}
      {row('margins', t('Margins'), <MarginsDrawing step={settings.margins} />)}
    </div>
  );
}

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

// dots = only the colors, where there is little room
export function Papers({ settings, onChange, dots }) {
  const { theme } = useApp();
  const ofTheme = paperOfTheme(theme);
  const papers = [
    ['theme', t('As in the theme'), ofTheme],
    ...Object.entries(PAPERS).map(([id, paper]) => [id, t(paper.label), paper]),
    ['auto', t('Auto')],
    ['own', t('My colors'), settings.colors],
  ];
  return (
    <>
      <div className={`papers${dots ? ' paper-dots' : ''}`} role="group" aria-label={t('Paper')}>
        {papers.map(([id, name, colors]) => (
          <button
            key={id}
            type="button"
            aria-pressed={settings.paper === id}
            aria-label={dots ? name : undefined}
            title={id === 'auto' ? t('Light by day, sepia in the evening, dark at night') : dots ? name : undefined}
            style={colors && { background: colors.bg, color: colors.fg }}
            onClick={() => onChange({ ...settings, paper: id })}
          >
            {colors ? <span>Aa</span> : <span className="paper-auto" />}{!dots && ` ${name}`}
          </button>
        ))}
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

// the font, the spaces and the edges with one press
export function Styles({ settings, onChange }) {
  useEffect(showFonts, []);
  return (
    <div className="papers text-styles" role="group" aria-label={t('Text style')}>
      {Object.entries(STYLES).map(([id, { label, ...style }]) => (
        <button key={id} type="button" aria-pressed={hasStyle(settings, id)} onClick={() => onChange({ ...settings, ...style })}>
          <span style={{ fontFamily: shownFont(style.font) }}>Aa</span> {t(label)}
        </button>
      ))}
    </div>
  );
}

// the light of the screen while a book is open. "Auto" gives it back to the phone
function Light({ habits, onHabits }) {
  if (!canSetLight) return null;
  const set = (light) => onHabits({ ...habits, light });
  return (
    <div className="light-row" role="group" aria-label={t('Brightness')}>
      <Icon name="sun" size={14} />
      <input type="range" min="1" max="100" value={habits.light || 50} onChange={(e) => set(Number(e.target.value))} aria-label={t('Brightness')} />
      <Icon name="sun" size={20} />
      <button type="button" className="btn btn-small" aria-pressed={!habits.light} title={t('As bright as the phone wants')} onClick={() => set(0)}>{t('Auto')}</button>
    </div>
  );
}

// how the text of a book looks. a pdf is a picture, it has nothing of this
export function TextLook({ settings, onChange, fonts, onAddFonts, onDeleteFont }) {
  const set = (key) => (value) => onChange({ ...settings, [key]: value });
  return (
    <>
      <OwnFonts value={settings.font} fonts={fonts} onChange={set('font')} onAdd={onAddFonts} onDelete={onDeleteFont} />
      <label className="switch">
        <input type="checkbox" checked={settings.bolder} onChange={(e) => set('bolder')(e.target.checked)} />
        {t('Bolder letters')}
      </label>
      <Spaces settings={settings} onChange={onChange} />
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

// a phone: what is changed often, low enough to see the text over it. the rest is behind one button
function Quick({ settings, onChange, onZoom, habits, onHabits, onAll, children }) {
  return (
    <>
      <div className="quick-row">
        <div className="stepper" role="group" aria-label={t('Text size')}>
          <button type="button" className="btn btn-small" onClick={() => onZoom(-1)} aria-label={t('Smaller text')}><small>A</small></button>
          <output>{settings.size}%</output>
          <button type="button" className="btn btn-small" onClick={() => onZoom(1)} aria-label={t('Bigger text')}><big>A</big></button>
        </div>
        <button type="button" className="btn btn-small" onClick={onAll}><Icon name="gear" size={16} /> {t('Customize')}</button>
      </div>
      <Light habits={habits} onHabits={onHabits} />
      <Papers settings={settings} onChange={onChange} dots />
      <Styles settings={settings} onChange={onChange} />
      {children}
    </>
  );
}

let wasOpen = false; // the rest of the settings stays open until the program is closed

// fixed = pdf, djvu, cbz: a picture of a page has no font or text size, only zoom
export default function ReaderSettings({ settings, onChange, onZoom, fixed, comic, onComic, isPdf, noText, recognizer, fonts, onAddFonts, onDeleteFont, habits, onHabits }) {
  const set = (key) => (value) => onChange({ ...settings, [key]: value });
  const box = useRef(null);
  const isPhone = usePhone(); // there the window lies over the text
  const sheet = useSheet(); // and here only over the lower half of it
  const [all, setAll] = useState(false);
  const isQuick = sheet && !fixed;
  useLeave(box, true);
  useEffect(() => { box.current.scrollTop = 0; }, [all]);
  const percent = fixed ? settings.zoom * 100 : settings.size;
  const asText = isPdf && !comic?.on && (
    <label className="switch" title={noText ? t('This PDF is a scan: it has no text, only pictures of pages') : undefined}>
      <input type="checkbox" checked={settings.asText && !noText} disabled={noText} onChange={(e) => set('asText')(e.target.checked)} />
      {noText ? t('This PDF is a scan: it has no text, only pictures of pages') : t('Fit the text to the screen')}
    </label>
  );
  const rest = (
    <>
      {!fixed && <TextLook settings={settings} onChange={onChange} fonts={fonts} onAddFonts={onAddFonts} onDeleteFont={onDeleteFont} />}
      {(fixed ? !comic?.strip : settings.flow === 'paginated') && (
        <>
          <Choice label={isAndroid ? 'When the screen is on its side' : 'On a wide screen'} value={settings.columns} onChange={set('columns')} options={[[1, 'One page'], [2, 'Two pages']]} />
          {window.innerWidth < window.innerHeight && <p className="muted small-hint">{canTurnScreen ? t('Two pages need a wide screen: choose “On its side” below') : t('Two pages need a wide window')}</p>}
          <PageTurns habits={habits} onHabits={onHabits} />
        </>
      )}
      <Turning habits={habits} onHabits={onHabits} />
      <label className="switch">
        <input type="checkbox" checked={Boolean(settings.own)} onChange={(e) => set('own')(e.target.checked)} />
        {t('Only for this book')}
      </label>
      <Link to="/settings?tab=reading" className="muted">{t('All settings of reading')}</Link>
    </>
  );
  if (isQuick) {
    return (
      <div className="popover popover-quick" ref={box}>
        {all ? (
          <>
            <button type="button" className="btn btn-flat btn-small quick-back" onClick={() => setAll(false)}><Icon name="back" size={16} /> {t('Back')}</button>
            <FontChoice settings={settings} onChange={onChange} own={fonts} />
            {rest}
          </>
        ) : <Quick settings={settings} onChange={onChange} onZoom={onZoom} habits={habits} onHabits={onHabits} onAll={() => setAll(true)}>{asText}</Quick>}
      </div>
    );
  }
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
      <Light habits={habits} onHabits={onHabits} />
      <Papers settings={settings} onChange={onChange} />
      {!fixed && <Styles settings={settings} onChange={onChange} />}
      {!fixed && <FontChoice settings={settings} onChange={onChange} own={fonts} />}
      {asText}
      {recognizer && !comic?.on && <Recognizer {...recognizer} />}
      {fixed && (
        <label className="switch">
          <input type="checkbox" checked={settings.crop} onChange={(e) => set('crop')(e.target.checked)} />
          {t('Cut empty margins')}
        </label>
      )}
      <details className="more" open={wasOpen} onToggle={(e) => { wasOpen = e.currentTarget.open; }}>
        <summary>{t('More settings')}</summary>
        {rest}
      </details>
    </div>
  );
}
