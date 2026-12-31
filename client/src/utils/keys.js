// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { isComputer } from './device.js';

// all keys of the program in one list. a key is written by its place on the keyboard (Ctrl+KeyK), so it works with any layout
export const ACTIONS = {
  palette: { label: 'Quick jump', usual: ['Ctrl+KeyK'] },
  help: { label: 'All the keys', usual: ['Shift+Slash', 'F1'] },
  settings: { label: 'Settings', usual: ['Ctrl+Comma'] },
  library: { label: 'All books', usual: ['Alt+KeyL'] },
  theme: { label: 'Next theme', usual: ['Alt+KeyT'] },
  side: { label: 'Side panel', usual: ['Alt+KeyS'] },
  next: { label: 'page to the right', book: true, usual: ['ArrowRight'] },
  prev: { label: 'page to the left', book: true, usual: ['ArrowLeft'] },
  find: { label: 'find in the book', book: true, usual: ['Ctrl+KeyF'] },
  bigger: { label: 'bigger text or picture', book: true, usual: ['Equal', 'Shift+Equal', 'NumpadAdd', 'Ctrl+Equal', 'Ctrl+Shift+Equal', 'Ctrl+NumpadAdd'] },
  smaller: { label: 'smaller text or picture', book: true, usual: ['Minus', 'NumpadSubtract', 'Ctrl+Minus', 'Ctrl+NumpadSubtract'] },
  bookmark: { label: 'bookmark', book: true, usual: ['KeyB'] },
  mark: { label: 'mark the selected text with the last color', book: true, usual: ['KeyH'] },
  focus: { label: 'only the book', book: true, usual: ['KeyF'] },
  ruler: { label: 'reading ruler', book: true, usual: ['KeyR'] },
  auto: { label: 'the book moves by itself', book: true, usual: ['KeyA'] },
  draw: { label: 'draw on the page, in a PDF, DjVu or comic', book: true, usual: ['KeyP'] },
  aloud: { label: 'read aloud, from the selected words or from the top', book: true, usual: ['KeyS'] },
  back: { label: 'back to the place before the jump', book: true, usual: ['Alt+ArrowLeft'] },
};

// these ones work the same everywhere: they press buttons, close windows, turn pages and copy text
const FIXED = /^(Shift\+)?(Enter|NumpadEnter|Tab|Space|Escape|Backspace|PageUp|PageDown)$|^Ctrl\+Key[ACQVXZ]$/;
const COMBO = /^(Ctrl\+)?(Alt\+)?(Shift\+)?[A-Z]\w*$/;
export const isFixed = (combo) => FIXED.test(combo);

// '' = only Ctrl, Alt or Shift is held
export function comboOf({ code, ctrlKey, metaKey, altKey, shiftKey }) {
  if (!code || /^(Control|Shift|Alt|Meta|OS|CapsLock|Fn|Unidentified)/.test(code)) return '';
  return `${ctrlKey || metaKey ? 'Ctrl+' : ''}${altKey ? 'Alt+' : ''}${shiftKey ? 'Shift+' : ''}${code}`;
}

const SIGNS = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Equal: '+', Minus: '−', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', BracketLeft: '[', BracketRight: ']', NumpadAdd: 'Num +', NumpadSubtract: 'Num −' };
// what is written on the key: Ctrl K
export function nameOf(combo) {
  if (!combo) return '';
  if (combo === 'Shift+Slash') return '?';
  const parts = combo.split('+');
  const code = parts.pop();
  return [...parts, SIGNS[code] ?? code.replace(/^(Key|Digit)(?=.$)/, '').replace(/^Numpad/, 'Num ')].join(' ');
}

// ---------- the keys of the reader of the books. only what is changed is kept: { bookmark: 'KeyM', ruler: '' }, '' = no key ----------
export function cleanKeys(saved) {
  return Object.fromEntries(Object.entries(saved ?? {}).filter(([id, combo]) => Object.hasOwn(ACTIONS, id) && (combo === '' || (typeof combo === 'string' && COMBO.test(combo) && !isFixed(combo)))));
}

function load() {
  try {
    return cleanKeys(JSON.parse(globalThis.localStorage?.getItem('keys') ?? '{}'));
  } catch {
    return {}; // not mine, the usual keys
  }
}

let changes = load();
const listeners = new Set();
export const getKeys = () => changes;
export function onKeys(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function setKeys(next) {
  changes = cleanKeys(next);
  globalThis.localStorage?.setItem('keys', JSON.stringify(changes));
  listeners.forEach((listener) => listener());
}

export function combosOf(id, keys = changes) {
  if (!Object.hasOwn(keys, id)) return ACTIONS[id].usual;
  return keys[id] ? [keys[id]] : [];
}
export const keyOf = (id, keys) => nameOf(combosOf(id, keys)[0]);
// the text of a hint: Find in the book (Ctrl F). a phone has no keys
export const withKey = (text, id) => (isComputer && keyOf(id) ? `${text} (${keyOf(id)})` : text);
export const ownerOf = (combo, keys = changes) => Object.keys(ACTIONS).find((id) => combosOf(id, keys).includes(combo));
export const actionOf = (event) => {
  const combo = comboOf(event);
  return combo ? ownerOf(combo) : undefined;
};

// gives the key to the action. the one that had it stays with its other keys or with none
export function giveKey(id, combo, keys = changes) {
  const next = { ...keys };
  const owner = combo && ownerOf(combo, keys);
  if (owner && owner !== id) next[owner] = combosOf(owner, keys).find((one) => one !== combo) ?? '';
  next[id] = combo;
  if (combo && combo === ACTIONS[id].usual[0]) delete next[id];
  // the usual keys could be taken by somebody meanwhile
  if (!Object.hasOwn(next, id) && ACTIONS[id].usual.some((one) => Object.keys(ACTIONS).some((other) => other !== id && combosOf(other, next).includes(one)))) next[id] = combo;
  return next;
}
