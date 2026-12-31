// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one window with short steps: the setup of the program or the lesson. everything of the setup is also in the settings
import { useEffect, useId, useRef, useState } from 'react';
import { LANGUAGES, t } from '../i18n/index.js';
import Sample from '../reader/Sample.jsx';
import { loadHabits } from '../reader/habits.js';
import { loadSettings, saveSettings } from '../reader/settings.js';
import { fadeOut, isStill } from '../utils/moves.js';
import { unfold } from '../utils/unfold.js';
import useBack from '../utils/useBack.js';
import { usePhone } from '../utils/useWide.js';
import { HandDrawing } from './Drawn.jsx';
import Icon from './Icon.jsx';
import { PageLook, ShelfLook } from './LookChoices.jsx';
import Scene from './Scene.jsx';
import ThemeChoice from './ThemeChoice.jsx';

const LOCK = 5; // seconds for the words where the lesson can be found again

function Language({ language, onLanguage }) {
  return (
    <div className="guide-languages" role="group" aria-label={t('Language')}>
      {Object.entries(LANGUAGES).map(([code, name]) => (
        <button key={code} type="button" lang={code} aria-pressed={language === code} onClick={() => onLanguage(code)}>{name}{language === code && <Icon name="check" size={18} />}</button>
      ))}
    </div>
  );
}

function Hand({ look, onLook }) {
  return (
    <div className="layout-cards guide-hands" role="group" aria-label={t('Which hand holds the phone?')}>
      {[['left', 'Left'], ['right', 'Right']].map(([hand, name]) => (
        <button key={hand} type="button" className="layout-card" aria-pressed={(look.hand || 'right') === hand} onClick={() => onLook({ ...look, hand })}>
          <HandDrawing hand={hand} />
          <span>{t(name)}</span>
        </button>
      ))}
    </div>
  );
}

function Letters({ look }) {
  const [settings, setSettings] = useState(() => loadSettings());
  const [habits] = useState(loadHabits);
  return (
    <>
      <Sample settings={settings} habits={habits} eink={look.eink} short />
      <label className="field">
        <span>{t('Text size')} <output className="muted">{settings.size}%</output></span>
        <input type="range" min="70" max="200" step="10" value={settings.size} onChange={(e) => setSettings(saveSettings({ ...settings, size: Number(e.target.value) }))} />
      </label>
    </>
  );
}

// outside of the list: a new function would build the cards again after every choice
const Library = ({ look, onLook }) => <ShelfLook look={look} onLook={onLook} brief />;

// title, about, and Body or the name of a drawing
const setupOf = (phone) => [
  { logo: true, title: 'Welcome to Maqros', about: 'A few questions to set the program up. You can change every answer later in the settings.', Body: Language },
  { title: 'Colors', about: 'Every theme has a light and a dark side.', Body: ThemeChoice },
  ...(phone ? [{ title: 'Which hand holds the phone?', about: 'The menu of an open book and the button that brings you back will lie under your thumb.', Body: Hand }] : []),
  { title: 'Library', about: 'How your books are shown and what they stand on.', Body: Library },
  { title: 'Open book', about: 'How many buttons stay around the page.', Body: PageLook },
  { title: 'Letters', about: 'Take the size that is comfortable for your eyes.', Body: Letters },
];

const lessonOf = (phone) => [
  { ask: true, scene: 'turn', title: 'How to use Maqros', about: 'A few short pictures, less than a minute.' },
  ...(phone ? [
    { scene: 'turn', title: 'Turn the pages', about: 'Tap the right side of the page or swipe. The left side goes back.' },
    { scene: 'bars', title: 'The middle calls the buttons', about: 'Tap the middle of the page to show the buttons, tap again to hide them. Reading aloud, translation, search and the pen are in the round menu.' },
    { scene: 'mark', title: 'Mark what you like', about: 'Hold a finger on a word and choose a color. The word can be translated or get a note there too. A tap on a mark opens it again.' },
    { scene: 'size', title: 'Bigger letters', about: 'Move two fingers apart. The font, the paper and the margins are under the button “Aa”.' },
    { scene: 'add', title: 'Add books', about: 'The plus in the library takes files. A book can also be opened from the files of the phone or from a messenger.' },
    { scene: 'hold', title: 'What does this button do?', about: 'Hold a finger on any button, and it tells you.' },
  ] : [
    { scene: 'turn', title: 'Turn the pages', about: 'With the arrow keys or with the wheel of the mouse.' },
    { scene: 'bars', title: 'A click calls the buttons', about: 'Click the page to show the buttons, click again to hide them. Reading aloud, translation, search and the pen are under the three dots.' },
    { scene: 'mark', title: 'Mark what you like', about: 'Select words with the mouse and choose a color. They can be translated or get a note there too. A click on a mark opens it again.' },
    { scene: 'size', title: 'Bigger letters', about: 'Press plus or minus. The font, the paper and the margins are under the button “Aa”.' },
    { scene: 'add', title: 'Add books', about: 'Drop files on the library or press the plus.' },
    { scene: 'jump', title: 'Quick jump', about: 'Ctrl K finds a book, a page of the program or a setting by its name. The question mark shows all the keys.' },
  ]),
  { last: true, title: 'You can watch it again', about: 'You can open the lesson and the setup again in the settings, on the tab “About”.' },
];

export default function Guide({ part, again, onEnd, ...forLook }) {
  const ref = useRef(null);
  const body = useRef(null);
  const name = useId();
  const phone = usePhone();
  const [at, setAt] = useState(0);
  const [left, setLeft] = useState(again ? 0 : LOCK);
  const steps = part === 'setup' ? setupOf(phone) : lessonOf(phone);
  const step = steps[Math.min(at, steps.length - 1)];
  const { Body } = step;
  const locked = step.last && left > 0;
  const back = () => {
    if (locked) return;
    if (at) setAt(at - 1);
    else if (again) onEnd();
  };
  useBack(at > 0 || again, back);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) {
      dialog.showModal();
      if (again) unfold(dialog, isStill());
    }
    return () => {
      fadeOut(dialog);
      dialog.close();
    };
  }, [again]);
  useEffect(() => { // another step begins from its top, and a screen reader says its title
    body.current.scrollTop = 0;
    body.current.querySelector('h2').focus({ preventScroll: true });
  }, [at]);
  useEffect(() => {
    if (!step.last || !left) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [step.last, left]);

  const next = () => (step.last || at === steps.length - 1 ? onEnd() : setAt(at + 1));
  const skip = () => (part === 'setup' || again ? onEnd() : setAt(steps.length - 1)); // where to find it is said in any case
  return (
    <dialog ref={ref} className="guide" aria-labelledby={name} onCancel={(e) => { e.preventDefault(); back(); }}>
      <div className="guide-top">
        <p className="guide-dots" role="img" aria-label={t('Step {step} of {steps}', { step: at + 1, steps: steps.length })}>{steps.map((_, i) => <i key={i} className={i === at ? 'on' : ''} />)}</p>
        {!step.last && !step.ask && <button type="button" className="btn btn-flat btn-small" onClick={skip}>{again ? t('Close') : t('Skip')}</button>}
      </div>
      <div className={`guide-step${step.scene || step.last ? ' guide-lesson' : ''}`} ref={body} key={at}>
        {step.logo && <img src="/book.svg" alt="" width="84" height="84" />}
        {step.scene && <Scene name={step.scene} phone={phone} />}
        {step.last && <span className="guide-sign"><Icon name="gear" size={40} /></span>}
        <h2 id={name} tabIndex={-1}>{t(step.title)}</h2>
        <p className="muted">{t(step.about)}</p>
        {Body && <div className="guide-body"><Body {...forLook} /></div>}
      </div>
      <div className="guide-foot">
        {step.ask ? <button type="button" className="btn btn-big" onClick={skip}>{again ? t('Close') : t('I know it already')}</button>
          : at > 0 && <button type="button" className="btn btn-big" disabled={locked} onClick={back}>{t('Back')}</button>}
        <button type="button" className="btn btn-primary btn-big" disabled={locked} onClick={next}>
          {locked ? t('Close in {seconds} s', { seconds: left }) : step.ask ? t('Show me') : step.last ? t('To the books') : at === steps.length - 1 ? t('Done') : t('Next')}
        </button>
      </div>
    </dialog>
  );
}
