// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the sheet that can be written on. React draws the buttons around it, everything inside belongs to ProseMirror
import mathFontUrl from '@fontsource/stix-two-math/files/stix-two-math-math-400-normal.woff2?url';
import { baseKeymap, chainCommands, exitCode, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { ellipsis, emDash, InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, NodeSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import 'prosemirror-view/style/prosemirror.css';
import { schema } from './schema.js';

const { nodes, marks } = schema;

const isIn = (state, type) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type === type) return true;
  return false;
};

// the buttons: every one is a command of ProseMirror, a second press takes it back
export const actions = {
  mark: (name, attrs) => toggleMark(marks[name], attrs),
  marker: (shade) => (state, dispatch, view) => {
    const same = shownMarks(state).marker === shade;
    if (!same && shownMarks(state).marker) {
      if (!dispatch) return true;
      const { from, to, empty } = state.selection;
      dispatch(empty ? state.tr.addStoredMark(marks.marker.create({ shade })) : state.tr.removeMark(from, to, marks.marker).addMark(from, to, marks.marker.create({ shade })));
      return true;
    }
    return toggleMark(marks.marker, { shade })(state, dispatch, view);
  },
  text: setBlockType(nodes.paragraph),
  heading: (level) => (state, dispatch) => {
    const { parent } = state.selection.$from;
    const on = parent.type === nodes.heading && parent.attrs.level === level;
    return setBlockType(on ? nodes.paragraph : nodes.heading, on ? null : { level })(state, dispatch);
  },
  plain: (state, dispatch) => {
    const { parent, depth } = state.selection.$from;
    if (parent.type !== nodes.heading) return false;
    dispatch?.(state.tr.setNodeMarkup(state.selection.$from.before(depth), null, { ...parent.attrs, plain: !parent.attrs.plain }));
    return true;
  },
  align: (side) => (state, dispatch) => {
    const { from, to } = state.selection;
    const tr = state.tr;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.spec.attrs?.align) tr.setNodeMarkup(pos, null, { ...node.attrs, align: side });
    });
    dispatch?.(tr);
    return true;
  },
  quote: (state, dispatch, view) => (isIn(state, nodes.blockquote) ? lift : wrapIn(nodes.blockquote))(state, dispatch, view),
  list: (name) => (state, dispatch, view) => {
    if (isIn(state, nodes[name])) return liftListItem(nodes.list_item)(state, dispatch);
    return wrapInList(nodes[name])(state, dispatch, view);
  },
  undo,
  redo,
};

function shownMarks(state) {
  const { from, to, empty, $from } = state.selection;
  const found = {};
  const add = (list) => list.forEach(({ type, attrs }) => { found[type.name] = attrs.shade ?? attrs.href ?? true; });
  if (empty) add(state.storedMarks ?? $from.marks());
  else state.doc.nodesBetween(from, to, (node) => { if (node.isText) add(node.marks); });
  return found;
}

// what the buttons show as pressed
export function shownState(state) {
  const { $from, node } = state.selection;
  const { parent } = $from;
  return {
    marks: shownMarks(state),
    heading: parent.type === nodes.heading ? parent.attrs.level : 0,
    plain: parent.attrs.plain ?? false,
    align: parent.attrs.align,
    quote: isIn(state, nodes.blockquote),
    list: ['bullet_list', 'ordered_list'].find((name) => isIn(state, nodes[name])),
    node: node ? { name: node.type.name, attrs: node.attrs } : null,
    selected: !state.selection.empty && !node,
    undo: undo(state),
    redo: redo(state),
  };
}

const rules = inputRules({
  rules: [
    ellipsis,
    emDash,
    textblockTypeInputRule(/^(#{1,3})\s$/, nodes.heading, (match) => ({ level: match[1].length })),
    wrappingInputRule(/^\s*>\s$/, nodes.blockquote),
    wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list),
    wrappingInputRule(/^1[.)]\s$/, nodes.ordered_list),
    new InputRule(/^(?:\*\*\*|—-)$/, (state, match, start) => {
      const place = state.doc.resolve(start);
      return place.parent.type === nodes.paragraph ? state.tr.replaceRangeWith(place.before(), place.after(), nodes.divider.create()).insert(place.before() + 1, nodes.paragraph.create()) : null;
    }),
  ],
});

const newLine = chainCommands(exitCode, (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
  return true;
});

const plugins = () => [
  rules,
  keymap({
    'Mod-z': undo,
    'Mod-y': redo,
    'Shift-Mod-z': redo,
    Backspace: undoInputRule,
    'Mod-b': actions.mark('strong'),
    'Mod-i': actions.mark('em'),
    'Mod-u': actions.mark('underline'),
    'Shift-Enter': newLine,
    Enter: splitListItem(nodes.list_item),
    Tab: sinkListItem(nodes.list_item),
    'Shift-Tab': liftListItem(nodes.list_item),
  }),
  keymap(baseKeymap),
  history(),
];

// formulas come as MathML, the small library for it is loaded with the first one
let temml;
export const loadMath = async () => { temml ??= (await import('temml')).default; };
// the font of the formulas for a book, other readers may have none
export const loadMathFont = async () => new Uint8Array(await (await fetch(mathFontUrl)).arrayBuffer());
export const math = (tex, displayMode) => temml.renderToString(tex, { displayMode, xml: true });
export function goodFormula(tex) {
  try { temml.renderToString(tex, { throwOnError: true }); return true; } catch { return false; }
}

const drawFormula = (tag) => (node) => {
  const dom = document.createElement(tag);
  dom.dataset.tex = node.attrs.tex;
  loadMath().then(() => temml.render(node.attrs.tex, dom, { displayMode: tag === 'div' })).catch(() => { dom.textContent = node.attrs.tex; });
  return { dom };
};

// place = the element, body = the document. onChange(state, written) after everything that happens
export function openEditor(place, doc, { label, onChange, onOpen, onPictures }) {
  const view = new EditorView(place, {
    state: EditorState.create({ doc, plugins: plugins() }),
    attributes: { class: 'sheet-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, spellcheck: 'true' },
    nodeViews: { formula: drawFormula('div'), small_formula: drawFormula('span') },
    // the header and the buttons lie over the page
    scrollThreshold: { top: 80, bottom: 90, left: 0, right: 0 },
    scrollMargin: { top: 90, bottom: 110, left: 0, right: 0 },
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      onChange(view.state, tr.docChanged);
    },
    // a press on a picture, a note or a formula opens what is inside
    handleClickOn(_, pos, node, nodePos, event, direct) {
      if (!direct || !['picture', 'footnote', 'formula', 'small_formula'].includes(node.type.name)) return false;
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)));
      onOpen(node.type.name, node.attrs);
      return true;
    },
    handlePaste(_, event) {
      const files = [...event.clipboardData?.files ?? []].filter((file) => file.type.startsWith('image/'));
      if (!files.length || event.clipboardData.getData('text/html')) return false;
      onPictures(files);
      return true;
    },
    handleDrop(_, event) {
      const files = [...event.dataTransfer?.files ?? []].filter((file) => file.type.startsWith('image/'));
      if (!files.length) return false;
      onPictures(files);
      return true;
    },
  });
  onChange(view.state, false);
  return view;
}

// to the heading that was chosen in the contents
export function goTo(view, pos) {
  view.nodeDOM(pos)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

const LONGEST = 1600; // pixels of a side, enough for a page of a tablet

export async function pictureOf(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff'; // a jpeg is not transparent
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.84);
}
