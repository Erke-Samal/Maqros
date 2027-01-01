// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { hasStyle, PAPERS, STYLES, DEFAULTS, bookCss } from '../src/reader/settings.js';
import { allThemes, cleanLook, isHidden, LOOK, ownFrom, pageLookOf, removeOwn, returnOwn, shelfLookOf, themeOf, withBefore, withHidden, withOwn } from '../src/theme.js';
import { cleanOwn, derive, isDarkTheme, ownTheme, paperOfTheme, PLAIN_STYLE, readerTheme, readyTheme, styleOf, STYLES_OF, THEMES } from '../src/themes.js';
import { colorsOfPixels, PHOTO, recipeOf } from '../src/utils/backPicture.js';
import { contrast, hsl, mix, worst } from '../src/utils/colors.js';
import { FONTS, renamed } from '../src/utils/fonts.js';

const SIDES = Object.keys(THEMES).flatMap((id) => [false, true].map((dark) => [`${id}, ${dark ? 'dark' : 'light'}`, readyTheme(id, dark)]));
const BOTH = SIDES.map(([, theme]) => theme);

test('letters are readable on every paper', () => {
  for (const [name, { bg, fg, link }] of Object.entries(PAPERS)) {
    assert.ok(contrast(bg, fg) >= 7, `${name}: ${contrast(bg, fg)}`);
    assert.ok(contrast(bg, link) >= 4.5, `${name}, link: ${contrast(bg, link)}`);
  }
});

const readable = (theme, name, flat) => {
  const { backs, vars } = flat ? readerTheme(theme, flat) : derive(theme);
  for (const key of ['--text', '--muted', '--accent-text', '--danger']) assert.ok(worst(vars[key], backs) >= 4.5, `${name}, ${key}: ${worst(vars[key], backs)}`);
  assert.ok(contrast(vars['--on'], vars['--accent']) >= 4.5, `${name}, button`);
};

test('every theme is readable, also around every paper of a book', () => {
  for (const [name, theme] of SIDES) {
    readable(theme, name);
    for (const [paper, colors] of Object.entries(PAPERS)) readable(theme, `${name} + ${paper}`, colors);
  }
});

test('every theme is a light and a dark one of the same strength', () => {
  for (const [name, theme] of SIDES) {
    assert.equal(isDarkTheme(theme), name.endsWith('dark'), name);
    const [ink, accent] = [contrast(theme.bg, theme.text), contrast(theme.bg, theme.accent)];
    assert.ok(ink >= 12.5 && ink <= 18.5, `${name}: letters ${ink}`);
    assert.ok(accent >= 4.5 && accent <= 12, `${name}: accent ${accent}`);
  }
  // no two of them look like one
  for (const dark of ['light', 'dark']) assert.equal(new Set(SIDES.filter(([name]) => name.endsWith(dark)).map(([, { bg }]) => bg)).size, Object.keys(THEMES).length);
});

test('an own theme with bad colors is still readable', () => {
  for (const [bg, text, accent] of [['#ffffff', '#ffffff', '#ffffff'], ['#000000', '#000000', '#000000'], ['#777777', '#777777', '#777777'], ['#ffff00', '#ffffff', '#ff00ff']]) {
    for (const glass of [0, 100]) readable({ bg, text, accent, r: 8, glass }, `${bg} ${glass}`);
  }
});

test('every theme has a whole style', () => {
  assert.deepEqual(Object.keys(STYLES_OF), [...Object.keys(THEMES), 'material', 'fluent']);
  for (const [id, style] of [...Object.entries(STYLES_OF), ['plain', PLAIN_STYLE]]) {
    assert.ok(FONTS[style.title], id);
    assert.ok(style.time >= 100 && style.time <= 420 && style.lift >= 0, id);
    assert.equal(style.ease.length, 4, id);
    for (const key of ['from', 'span', 's', 'top', 'bottom']) assert.ok(Number.isFinite(style.covers[key]), `${id}, ${key}`);
    const { vars } = derive({ ...readyTheme(THEMES[id] ? id : 'paper', false), id });
    for (const key of ['--time', '--move', '--ease', '--lift-by', '--cover-from', '--cover-span', '--cover-s', '--cover-top', '--cover-bottom']) assert.ok(vars[key] !== undefined, `${id}, ${key}`);
  }
});

test('white letters are readable on every drawn cover', () => {
  for (const [id, { covers: { from, span, s, top } }] of Object.entries(STYLES_OF)) {
    for (let hue = from; hue <= from + span; hue += 1) {
      const color = hsl(hue % 360, s / 100, top / 100);
      assert.ok(contrast('#ffffff', color) >= 4.5, `${id}, ${hue}: ${contrast('#ffffff', color)}`);
    }
  }
});

test('an own theme keeps the style of the theme it was made from', () => {
  const old = { id: 'own-1', name: '', bg: '#102030', text: '#ffffff', accent: '#ff0000', r: 6, glass: 20, serif: true };
  assert.equal(styleOf(old), PLAIN_STYLE, 'an old own theme looks as before');
  assert.equal(styleOf({ ...old, like: 'night' }), STYLES_OF.night);
  assert.deepEqual(cleanOwn([{ ...old, like: 'night' }]), [{ ...old, like: 'night' }]);
  assert.deepEqual(cleanOwn([{ ...old, like: 'constructor' }]), [old], 'a wrong like is dropped');
  const once = ownFrom({ ...LOOK, theme: 'forest' }, 'Mine');
  assert.equal(themeOf(once).like, 'forest');
  assert.equal(themeOf(ownFrom(once, 'Copy')).like, 'forest', 'a copy of a copy');
  // the switch "Titles in the font of a book" still works
  assert.match(derive({ ...old, like: 'night' }).vars['--title-font'], /book-font/);
  assert.doesNotMatch(derive({ ...old, like: 'forest', serif: false }).vars['--title-font'], /book-font|lora/);
});

test('a damaged look is usable', () => {
  assert.deepEqual(cleanLook({}, null), LOOK);
  assert.equal(LOOK.theme, 'paper');
  assert.deepEqual(cleanLook({ theme: 'constructor', mode: 5, own: 'x', size: 900, font: 'x', back: 1, veil: null, motion: 0, extra: 1 }, null), LOOK);
  // a theme that was deleted
  assert.equal(cleanLook({ theme: 'own-1', own: [] }, null).theme, 'paper');
});

test('own themes are checked one by one', () => {
  const good = { id: 'own-1', name: 'Mine', bg: '#102030', text: '#ffffff', accent: '#ff0000', r: 6, glass: 20, serif: true };
  const list = cleanOwn([good, good, null, { ...good, id: 'paper' }, { ...good, id: 'own-2', bg: 'red;}' }, { ...good, id: 'own-3', r: 900, glass: 'x', name: 5 }]);
  assert.deepEqual(list, [good, { ...good, id: 'own-3', r: 24, glass: 0, name: '' }]);
  assert.equal(cleanLook({ theme: 'own-1', own: [good] }, null).theme, 'own-1');
});

test('the program of an old reader does not change by itself', () => {
  const rest = { back: 'plain', veil: 88, font: 'lora', size: 115, eink: false };
  const old = { mode: 'light', color: 'pink', ...rest };
  const look = cleanLook(old, null);
  assert.deepEqual({ ...rest, ...look }, look);
  assert.equal(themeOf(look).bg, '#ffffff');
  assert.equal(themeOf(look).accent, '#b61673');
  assert.equal(themeOf(cleanLook({ ...old, back: 'warm' }, null)).bg, '#fbf7ef');
  assert.equal(themeOf(cleanLook({}, 'dark')).bg, '#1c1c1f');
  assert.equal(cleanLook({ style: 'warm', mode: 'light', color: 'green' }, null).theme, 'paper');
  assert.equal(cleanLook({ style: 'strict', mode: 'light', color: 'blue' }, null).theme, 'strict');
  // like the system: both sides stay
  const pink = cleanLook({ mode: 'auto', color: 'pink' }, null);
  assert.deepEqual([false, true].map((system) => themeOf(pink, system).bg), ['#ffffff', '#1c1c1f']);
  const auto = cleanLook({ style: 'warm', mode: 'auto', color: 'green' }, null);
  assert.deepEqual([auto.mode, auto.theme, themeOf(auto, true).bg, themeOf(auto, false).bg], ['auto', 'paper', '#1f1b17', '#f9f4ea']);
  // the second time nothing more happens
  assert.deepEqual(cleanLook(auto, 'dark'), auto);
});

test('a theme from the time when it was only light or only dark looks the same', () => {
  for (const [theme, bg] of [['paper', '#f9f4ea'], ['strict', '#ffffff'], ['glass', '#0b0d17'], ['night', '#0b0c0e'], ['forest', '#101a15'], ['aurora', '#0c1220']]) {
    for (const system of [false, true]) assert.equal(themeOf(cleanLook({ theme, night: 'night', auto: false }, null), system).bg, bg, theme);
  }
  const dark = { id: 'own-1', name: 'Mine', bg: '#102030', text: '#ffffff', accent: '#ff9090', r: 6, glass: 20, serif: true };
  assert.equal(themeOf(cleanLook({ theme: 'own-1', own: [dark], auto: false }, null), false).bg, '#102030');
  // one theme for the day, another one for the night
  for (const [theme, night, bg] of [['paper', 'forest', ['#f9f4ea', '#101a15']], ['strict', 'own-1', ['#ffffff', '#102030']], ['night', 'glass', ['#0b0c0e', '#0b0d17']]]) {
    const look = cleanLook({ theme, night, own: [dark], auto: true }, null);
    assert.deepEqual([false, true].map((system) => themeOf(look, system).bg), bg);
    assert.ok(look.own.some(({ id }) => id === 'own-1'));
    assert.deepEqual(cleanLook(JSON.parse(JSON.stringify(look)), null), look, 'the second time nothing more happens');
  }
});

test('an own theme has two sides too', () => {
  const one = { id: 'own-1', name: 'Mine', bg: '#fff4e0', text: '#302010', accent: '#b04020', r: 6, glass: 0, serif: true };
  assert.deepEqual(ownTheme(one, false), one);
  for (const [colors, dark] of [[one, true], [{ ...one, bg: '#102030', text: '#ffffff', accent: '#ff9090' }, false], [{ ...one, bg: '#999999', text: '#999999', accent: '#999999' }, true]]) {
    const other = ownTheme(colors, dark);
    assert.equal(isDarkTheme(other), dark);
    assert.ok(contrast(other.bg, other.text) >= 10 && contrast(other.bg, other.accent) >= 4.5);
  }
  // a color changes only in the mode that is seen, a corner in both
  const look = { ...LOOK, mode: 'dark', theme: 'own-1', own: [one] };
  const next = withOwn(withOwn(look, 'own-1', { bg: '#201030' }), 'own-1', { r: 20 });
  assert.deepEqual([themeOf(next).bg, themeOf({ ...next, mode: 'light' }).bg, themeOf({ ...next, mode: 'light' }).r], ['#201030', '#fff4e0', 20]);
  assert.deepEqual(cleanLook(JSON.parse(JSON.stringify(next)), null).own[0].other.bg, '#201030');
  // a light color in the dark mode does not turn the theme over under the hand
  const odd = withOwn(withOwn({ ...look, mode: 'light' }, 'own-1', { bg: '#101010' }), 'own-1', { text: '#eeeeee' });
  assert.deepEqual([themeOf(odd).bg, themeOf(odd).text], ['#101010', '#eeeeee']);
  // a copy of a ready one takes both sides
  const copy = ownFrom({ ...LOOK, mode: 'light', theme: 'forest' }, 'Copy');
  assert.deepEqual(['light', 'dark'].map((mode) => themeOf({ ...copy, mode }).bg), [THEMES.forest.light.bg, THEMES.forest.dark.bg]);
  assert.equal(allThemes(copy).length, Object.keys(THEMES).length + 2);
});

test('a style is only a set of the usual settings', () => {
  assert.ok(hasStyle(DEFAULTS, 'original'));
  for (const [id, { font }] of Object.entries(STYLES)) {
    assert.ok(font === 'book' || FONTS[font], id);
    assert.ok(hasStyle({ ...DEFAULTS, ...STYLES[id] }, id));
  }
  assert.match(bookCss({ ...DEFAULTS, ...STYLES.classic, fontCss: 'x' }), /text-indent: 1\.5em/);
  assert.doesNotMatch(bookCss(DEFAULTS), /undefined|text-indent|text-stroke/);
});

test('files of a font get the full address, the name is mine', () => {
  const css = "@font-face{font-family:Lora Variable;src:url(/assets/a.woff2)}@font-face{font-family:'PT Serif';src:url(\"/b.woff2\"),url(data:font/woff2;base64,AA)}";
  assert.equal(renamed(css, 'Mine', 'tauri://localhost'), '@font-face{font-family:Mine;src:url(tauri://localhost/assets/a.woff2)}@font-face{font-family:Mine;src:url("tauri://localhost/b.woff2"),url(data:font/woff2;base64,AA)}');
});

test('the paper of every theme is readable', () => {
  const own = (bg, text, accent) => ({ id: 'own-1', bg, text, accent, r: 8, glass: 0 });
  const bad = ['#ffffff', '#000000', '#7f7f7f', '#6d6d6d', '#8c8c8c', '#ff0000', '#00ff00', '#3344ff'].flatMap((bg) => [own(bg, bg, bg), own(bg, '#ffffff', '#000000'), own(bg, '#000000', '#ffffff')]);
  for (const theme of [...BOTH, ...bad]) {
    const { kind, bg, fg, link, code } = paperOfTheme(theme);
    for (const back of [bg, code]) {
      assert.ok(contrast(back, fg) >= 7, `${theme.bg} ${theme.text}: ${fg} on ${back}`);
      assert.ok(contrast(back, link) >= 4.5, `${theme.bg} ${theme.accent}: ${link} on ${back}`);
    }
    assert.equal(kind === 'dark', contrast('#ffffff', bg) > contrast('#000000', bg), theme.bg);
  }
  for (const theme of BOTH) assert.equal(paperOfTheme(theme).bg, theme.bg, 'a ready theme keeps its color');
  assert.deepEqual(['strict', 'paper', 'forest'].flatMap((id) => [false, true].map((dark) => paperOfTheme(readyTheme(id, dark)).kind)), ['light', 'dark', 'sepia', 'dark', 'sepia', 'dark']);
});

test('letters over the soft colors of a cover are readable, a white cover or a black one', () => {
  for (const theme of BOTH) {
    const { vars, backs, dark } = derive(theme);
    // the second half of the backs is with the shine, it does not come to these blocks
    const cards = theme.glass ? backs.slice(0, backs.length / 2).map((back) => mix(back, '#ffffff', dark ? 0.075 : 0.5)) : [vars['--solid']];
    for (const cover of ['#ffffff', '#000000', '#808080']) {
      for (const back of cards.map((card) => mix(card, cover, Number(vars['--tint'])))) {
        for (const name of ['--tint-text', '--tint-muted', '--tint-accent']) assert.ok(contrast(back, vars[name]) >= 4.5, `${theme.label} ${name}: ${vars[name]} on ${back}`);
      }
    }
  }
});

test('the layout: a phone and a computer have their own, a chosen one is for both', () => {
  assert.deepEqual([false, true].map((phone) => shelfLookOf(LOOK, phone)), ['calm', 'showcase']);
  assert.deepEqual([false, true].map((phone) => pageLookOf(LOOK, phone)), ['empty', 'floating']);
  const mine = { ...LOOK, shelfLook: 'catalog', pageLook: 'desk' };
  assert.deepEqual([shelfLookOf(mine, true), pageLookOf(mine, true)], ['catalog', 'desk']);
});

test('things of the library are hidden and shown again', () => {
  const hidden = withHidden(LOOK, 'side', true);
  assert.ok(isHidden(hidden, 'side') && !isHidden(LOOK, 'side'));
  assert.deepEqual(withHidden(hidden, 'side', false).hide, LOOK.hide);
});

test('titles under the covers are seen from the start, and once after the update', () => {
  assert.ok(!isHidden(LOOK, 'titles'));
  // before they were hidden from the start, and the whole look was saved with it
  const old = cleanLook({ ...LOOK, hide: ['side', 'names'] }, null);
  assert.deepEqual(old.hide, ['side']);
  // hidden by the reader now: stays so
  const mine = withHidden(old, 'titles', true);
  assert.deepEqual(cleanLook(JSON.parse(JSON.stringify(mine)), null).hide, ['side', 'titles']);
});

test('a deleted theme gives its place back to the one from before', () => {
  const pick = (look, id) => withBefore({ ...look, theme: id }, look);
  const night = pick(LOOK, 'night');
  const own = ownFrom(night, 'Mine');
  const mine = withBefore(own, night);
  const id = mine.theme;
  assert.equal(mine.themeBefore, 'night');
  const gone = withBefore(removeOwn(mine, id), mine);
  assert.deepEqual([gone.theme, gone.own.length, gone.themeBefore], ['night', 0, 'night']);
  // what was changed after it stays
  const back = returnOwn({ ...gone, size: 115 }, mine, id);
  assert.deepEqual([back.theme, back.own.length, back.size], [id, 1, 115]);
  assert.equal(returnOwn(back, mine, id), back, 'twice');
  // a theme that is not on now changes nothing
  const other = pick(mine, 'forest');
  assert.equal(removeOwn(other, id).theme, 'forest');
  assert.equal(removeOwn(other, id).themeBefore, '');
  // a look from before this version: the ready theme that it was made from
  assert.equal(removeOwn({ ...mine, themeBefore: '' }, id).theme, 'night');
});

test('the picture behind the pages', () => {
  assert.deepEqual(['faint', 'normal', 'clear', 30, 99, 'x'].map((veil) => cleanLook({ theme: 'paper', veil }, null).veil), [94, 88, 80, 30, 88, 88]);
  assert.deepEqual(cleanLook({ theme: 'paper', photo: { blur: 900, gray: 1, zoom: 5, x: -3, y: 'a', fit: 'x' } }, null).photo, { blur: 100, gray: false, zoom: 50, x: 0, y: 50, fit: 'fill' });
  assert.equal(recipeOf(PHOTO), '');
  assert.equal(recipeOf({ ...PHOTO, x: 5 }), '', 'the place is only css');
  assert.notEqual(recipeOf({ ...PHOTO, zoom: 150, x: 5 }), recipeOf({ ...PHOTO, zoom: 150 }));
  assert.equal(recipeOf({ ...PHOTO, fit: 'tiles', zoom: 150 }), '');
  const pixels = (...colors) => colors.flatMap(([rgb, count]) => Array.from({ length: count }, () => [...rgb, 255]).flat());
  for (const [picture, dark] of [[pixels([[20, 30, 60], 90], [[250, 160, 20], 10]), true], [pixels([[230, 235, 240], 90], [[40, 130, 90], 10]), false], [pixels([[128, 128, 128], 9]), false]]) {
    const { bg, text, accent } = colorsOfPixels(picture);
    assert.ok(contrast(bg, text) >= 7, `${bg} ${text}`);
    assert.ok(contrast(bg, accent) >= 4.5, `${bg} ${accent}`);
    assert.equal(contrast('#ffffff', bg) > contrast('#000000', bg), dark, bg);
  }
  assert.equal(colorsOfPixels([1, 2, 3, 0]), null, 'nothing is seen');
});
