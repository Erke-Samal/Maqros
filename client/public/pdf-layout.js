// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a page of a pdf is only letters with coordinates. here they become lines, and the lines become paragraphs.
// formulas, tables and drawings can't flow, so they stay pictures: "cut" is a place of the page to cut out.
// coordinates: x to the right, y down, a page of 100% is about 600 x 800

const sum = (list) => list.reduce((a, b) => a + b, 0);
const overlap = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
const side = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0); // how much two things stand under each other
const around = (list) => ({
  x0: Math.min(...list.map((p) => p.x0)), x1: Math.max(...list.map((p) => p.x1)),
  top: Math.min(...list.map((p) => p.top)), bottom: Math.max(...list.map((p) => p.bottom)),
});

// the value that has the most weight. pairs = [[value, weight], ...]
function mostly(pairs, fallback) {
  const weights = new Map();
  for (const [value, weight] of pairs) weights.set(value, (weights.get(value) ?? 0) + weight);
  return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
}

// the usual size of letters
export const bodySize = (pages) => mostly(pages.flatMap((page) => page.items.map((item) => [Math.round(item.size * 2) / 2, item.text.length])), 10);

const box = (item) => ({ ...item, top: item.y - item.size * 0.72, bottom: item.y + item.size * 0.22, ...item.root });

const BIG_SIGN = /CMEX|MathExt|Math.*Ex/i; // fonts that have only the parts of big brackets, sums and roots

// ---------- roots ----------

const hasSign = (item) => /√/.test(item.text) || BIG_SIGN.test(item.font.name);

// the line of a root and its sign, when the sign is drawn too. some programs draw both with one stroke
function drawnRoots(graphics, items, width) {
  const roots = [];
  for (const shape of graphics) {
    if (!shape.sloping || shape.x1 - shape.x0 > width * 0.45) continue;
    const size = Math.max(0, ...items.filter((item) => item.text.trim() && item.y > shape.top && item.y < shape.bottom + item.size * 0.3
      && item.x1 > shape.x0 && item.x0 < shape.x1 + item.size).map((item) => item.size));
    const height = shape.bottom - shape.top;
    if (!size || height < size * 0.6 || height > size * 3) continue;
    const line = { top: shape.top, bottom: shape.top + 0.5, sign: shape };
    const rule = graphics.find((g) => g.bottom - g.top < 1.5 && Math.abs(g.x0 - shape.x1) < size * 0.3 && Math.abs(g.top - shape.top) < size * 0.2);
    if (rule) roots.push({ ...rule, sign: shape });
    else if (shape.x1 - shape.x0 > size) roots.push({ ...line, x0: shape.x0 + Math.min(height * 0.6, size * 0.8), x1: shape.x1 });
  }
  return roots;
}

// letters are often one item with what comes after the root: "32361 = 179" with a line only over 32361.
// the width of one letter is not known, so narrow ones count as a half
function splitAtRoots(items, rules, width) {
  const weight = (text) => sum([...text].map((letter) => (/[\s.,:;'|!()il]/.test(letter) ? 0.5 : 1)));
  for (const rule of rules) {
    if (rule.x1 - rule.x0 > width * 0.45) continue;
    if (!rule.sign && !items.some((item) => hasSign(item) && Math.abs(item.x1 - rule.x0) < item.size * 0.3 && Math.abs(item.y - rule.top) < item.size * 1.2)) continue;
    for (const edge of [rule.x0, rule.x1]) {
      const at = items.findIndex((item) => !hasSign(item) && item.x0 < edge - 1 && item.x1 > edge + 1
        && item.y > rule.bottom + item.size * 0.4 && item.y < rule.bottom + item.size * 1.3);
      if (at < 0) continue;
      const item = items[at];
      const letters = [...item.text];
      const target = (edge - item.x0) / (item.x1 - item.x0) * weight(item.text);
      let count = 0;
      const miss = (n) => Math.abs(weight(letters.slice(0, n).join('')) - target);
      for (let n = 1; n <= letters.length; n++) if (miss(n) < miss(count)) count = n;
      if (count === 0 || count === letters.length) continue;
      const [first, second] = [letters.slice(0, count).join(''), letters.slice(count).join('')];
      const parts = [{ ...item, text: first.trimEnd(), x1: edge }];
      if (/\s$/.test(first) || /^\s/.test(second)) parts.push({ ...item, text: ' ', x0: edge, x1: edge });
      items.splice(at, 1, ...parts, { ...item, text: second.trimStart(), x0: edge });
    }
  }
}

// a line close over letters is a root. its sign is often not in the text at all, and "a√x" would become "a x".
// the letters of a root become one item, it can be inside a fraction too
function toRoots(items, rules, width) {
  for (const rule of [...rules].sort((a, b) => (a.x1 - a.x0) - (b.x1 - b.x0))) {
    if (rule.x1 - rule.x0 > width * 0.45) continue;
    const inside = items.filter((item) => item.text.trim() && item.x0 > rule.x0 - 2 && item.x1 < rule.x1 + 3);
    // under a high sign the letters can be lower
    const hasHighSign = items.some((item) => BIG_SIGN.test(item.font.name) && item.text.trim()
      && Math.abs(item.x1 - rule.x0) < item.size * 0.3 && Math.abs(item.y - rule.top) < item.size * 0.3);
    const lowest = hasHighSign ? 1.4 : 1.15;
    const under = inside.filter((item) => item.y > rule.bottom + item.size * 0.4 && item.y < rule.bottom + item.size * lowest);
    if (!under.length) continue;
    const letters = around(under.map(box));
    const size = Math.max(...under.map((item) => item.size));
    if (letters.x0 - rule.x0 > size * 0.3 || rule.x1 - letters.x1 > size * 0.3) continue;
    // a root over a whole fraction: the fraction takes its place, and its sign is a big one
    if (rules.some((other) => other !== rule && side(other, rule) > size * 0.3 && other.top > rule.top + size * 0.5 && other.top < rule.top + size * 1.7)) continue;
    // with letters over the line it is a fraction, if there is no other line between them
    const isOver = (item) => item.y < rule.top && item.y > rule.top - item.size * 1.1
      && !rules.some((other) => other !== rule && side(other, rule) > 0 && other.top > item.y && other.top < rule.top);
    if (inside.some(isOver)) continue;
    const signs = items.filter((item) => hasSign(item)
      && item.x1 > rule.x0 - size * 0.5 && item.x0 < rule.x0 && Math.abs(item.y - rule.top) < size * 1.2);
    const x0 = Math.min(rule.sign?.x0 ?? rule.x0 - size * 0.85, ...signs.map((item) => item.x0));
    const y = Math.max(...under.map((item) => item.y));
    const root = {
      text: '\uFFFC', x0, x1: Math.max(rule.x1, letters.x1), y, size, font: { name: '' }, // the sign goes a little lower than the letters
      root: { top: rule.top, bottom: Math.max(letters.bottom + size * 0.05, rule.sign?.bottom ?? 0) },
    };
    items.splice(items.indexOf(under[0]), 1, root);
    for (const item of [...signs, ...under]) if (items.includes(item)) items.splice(items.indexOf(item), 1);
  }
}

// roots that are not a part of a fraction
function freeRoots(items) {
  return items.filter((item) => item.root && !item.fraction).map((item) => {
    Object.assign(item, item.root, { fraction: true });
    return { items: [item], ...around([item]), y: item.y, size: item.size };
  });
}

// ---------- fractions ----------

// a short line with letters over and under it. gives [{ items, y, ... }], y = where the line of text should be
function toFractions(items, rules, width) {
  const fractions = [];
  for (const rule of [...rules].sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0))) {
    const length = rule.x1 - rule.x0;
    if (length > width * 0.45) continue;
    const near = items.filter((item) => item.text.trim() && !item.fraction && item.x0 > rule.x0 - 3 && item.x1 < rule.x1 + 3
      && Math.abs(item.y - rule.top) < item.size * 2.6);
    const big = Math.max(...near.map((item) => item.size));
    const over = near.filter((item) => item.y < rule.top - item.size * 0.12 && item.y > rule.top - big * 1.1);
    const under = near.filter((item) => item.y > rule.bottom + item.size * 0.3 && item.y < rule.bottom + big * 1.4);
    const wide = (list) => sum(list.map((item) => item.x1 - item.x0));
    if (!over.length || !under.length || Math.max(wide(over), wide(under)) < length * 0.5) continue;
    const parts = [...over, ...under];
    for (const item of parts) Object.assign(item, box(item), { fraction: true });
    const size = Math.max(...parts.map((item) => item.size));
    fractions.push({ items: parts, ...around([rule, ...parts]), y: rule.top + size * 0.25, size });
  }
  return fractions;
}

// these signs hang down from their place, so they look for their line like fractions
function toSigns(items) {
  return items.filter((item) => BIG_SIGN.test(item.font.name) && item.text.trim() && !item.fraction).map((item) => {
    const height = item.size * (/[RPHIJK∫√∑]/.test(item.text) ? 1.15 : 2.3);
    Object.assign(item, { top: item.y, bottom: item.y + height, fraction: true });
    return { items: [item], ...around([item]), y: item.y + height / 2 + item.size * 0.25, size: item.size };
  });
}

// raised and lowered letters belong to the big ones beside them
function toRaised(pieces, signs) {
  for (const piece of pieces) {
    const size = Math.max(...piece.items.map((item) => item.size));
    const y = piece.items[0].y;
    const owner = pieces.find((other) => other !== piece && other.items.some((item) => item.size * 0.86 > size
      && Math.min(Math.abs(piece.x0 - item.x1), Math.abs(item.x0 - piece.x1)) < item.size * 0.5
      && y > item.y - item.size * 0.9 && y < item.y + item.size * 0.5 && piece.x1 - piece.x0 < item.size * 6));
    // the power of a big bracket. its own place is the top of the bracket
    const sign = !owner && signs.find((other) => other.size * 0.86 > size && piece.x0 - other.x1 > -1 && piece.x0 - other.x1 < other.size * 0.5
      && y > other.top - other.size * 0.3 && y < other.bottom && piece.x1 - piece.x0 < other.size * 6);
    if (owner) Object.assign(piece, { y: owner.items[0].y, size: owner.items[0].size, raised: true });
    if (sign) Object.assign(piece, { y: sign.y, size: sign.size, raised: true });
  }
  return pieces;
}

// ---------- columns ----------

// pieces = parts of a line that were written one after another
function toPieces(items) {
  const pieces = [];
  let last;
  let space = false;
  for (const item of items) {
    if (!item.text.trim()) {
      space = true;
      continue;
    }
    if (item.fraction) {
      if (space) item.spaced = true;
      space = false;
      last = undefined;
      continue;
    }
    const end = last?.items.at(-1);
    const gap = end && item.x0 - end.x1;
    const part = { ...box(item), space };
    space = false;
    if (end && Math.abs(item.y - end.y) < end.size * 0.5 && gap > -end.size * 0.5 && gap < end.size * 1.2) {
      last.items.push(part);
      Object.assign(last, around(last.items));
    } else {
      last = { items: [part], ...around([part]) };
      pieces.push(last);
    }
  }
  return pieces;
}

// the empty place between two columns, or null
function findGutter(pieces) {
  const rows = pieces.filter((piece) => piece.items);
  if (rows.length < 14) return null;
  const { x0, x1 } = around(rows);
  const width = x1 - x0;
  let best = null;
  for (let x = x0 + width * 0.3; x <= x0 + width * 0.7; x += 2) {
    const left = rows.filter((row) => row.x1 <= x);
    const right = rows.filter((row) => row.x0 >= x);
    const crossing = rows.length - left.length - right.length;
    if (Math.min(left.length, right.length) < 6 || crossing > Math.min(left.length, right.length) * 0.25) continue;
    // both columns are full of text. in a table or a list of contents one side is almost empty
    const full = (side, space) => sum(side.map((row) => row.x1 - row.x0)) / side.length > space * 0.55;
    if (!full(left, x - x0) || !full(right, x1 - x)) continue;
    if (!best || crossing < best.crossing) best = { crossing, from: x, to: x };
    else if (crossing === best.crossing && x - best.to <= 2) best.to = x;
  }
  return best && (best.from + best.to) / 2;
}

// the parts of a page in the order of reading
function toStreams(pieces) {
  const gutter = findGutter(pieces);
  if (!gutter) return [pieces];
  const streams = [];
  let left = [];
  let right = [];
  let wide = [];
  const flush = () => {
    streams.push(left, right);
    left = [];
    right = [];
  };
  for (const piece of [...pieces].sort((a, b) => a.top - b.top)) {
    if (piece.x0 < gutter && piece.x1 > gutter) {
      if (!wide.length) flush();
      wide.push(piece);
      continue;
    }
    if (wide.length) {
      streams.push(wide);
      wide = [];
    }
    (piece.x1 <= gutter ? left : right).push(piece);
  }
  streams.push(wide);
  flush();
  return streams.filter((stream) => stream.length);
}

// ---------- lines ----------

const WORDS = /\p{L}{3,}/gu;
// a big first letter of a chapter belongs to the first of the lines near it
function fixBigLetters(pieces, size) {
  for (const piece of pieces) {
    const [item] = piece.items ?? [];
    if (!item || piece.items.length > 1 || item.text.trim().length > 2 || item.size < size * 1.8 || !/\p{L}/u.test(item.text)) continue;
    const near = pieces.filter((p) => p !== piece && p.items && p.x0 >= item.x1 - 3 && p.x0 - item.x1 < size * 2 && overlap(p, piece) > 0)
      .sort((a, b) => a.top - b.top);
    if (near.length < 2) continue;
    const first = near[0].items[0];
    Object.assign(item, { size: first.size, y: first.y, top: first.top, bottom: first.bottom });
    Object.assign(piece, around([item]));
    first.space = false;
    first.glued = true;
    for (const { items: [part] } of near.slice(1)) part.beside = item.x1 - item.x0; // these lines are not indented
  }
}

// things that stand over each other (fractions, sums) can't be a line of text. they are joined into zones
function findZones(items, fractions, base, size) {
  const zones = [];
  const add = (part) => {
    const zone = { ...around([part]), items: part.items ? [...part.items] : [part] };
    for (let i = zones.length - 1; i >= 0; i--) {
      if (side(zones[i], zone) < -size * 0.35) continue;
      zone.items.push(...zones[i].items);
      Object.assign(zone, around(zone.items));
      zones.splice(i, 1);
    }
    zones.push(zone);
  };
  const isSmall = (item) => item.size < size * 0.86;
  fractions.forEach(add);
  for (const item of items) {
    const shift = Math.abs(item.y - base);
    const stacked = shift > size * (isSmall(item) ? 0.75 : 0.25);
    const both = isSmall(item) && shift > size * 0.1
      && items.some((other) => other !== item && isSmall(other) && Math.abs(other.y - item.y) > size * 0.3 && side(other, item) > 0.5);
    if (stacked || both) add(item);
  }
  // what stands inside a zone belongs to it, and a root holds what comes after it
  for (let changed = true; changed;) {
    changed = false;
    for (const item of items) {
      const root = /√$/.test(item.text.trim());
      const zone = zones.find((z) => !z.items.includes(item) && side(z, item) > (item.x1 - item.x0) * 0.4);
      if (!zone && !(root && !zones.some((z) => z.items.includes(item)))) continue;
      add(item);
      if (root) add(items.filter((other) => other.x0 >= item.x1 - 2).sort((a, b) => a.x0 - b.x0)[0] ?? item);
      changed = true;
    }
  }
  for (const zone of zones) zone.items = [...new Set(zone.items)];
  return zones;
}

const cutOf = ({ x0, x1, top, bottom }, pad) => ({ x: x0 - pad, y: top - pad, width: x1 - x0 + pad * 2, height: bottom - top + pad * 2 });

// parts of one line -> { runs, x0, x1, top, bottom, y, size, ... }
function toLine(parts, rules) {
  const fractions = parts.filter((part) => part.y !== undefined && !part.raised);
  const letters = parts.filter((part) => part.y === undefined || part.raised).flatMap((part) => part.items).sort((a, b) => a.x0 - b.x0);
  const items = letters.length ? letters : fractions.flatMap((part) => part.items);
  const size = mostly(items.map((item) => [Math.round(item.size * 10) / 10, item.x1 - item.x0]), 10);
  const base = mostly(items.filter((item) => item.size > size * 0.86).map((item) => [Math.round(item.y), item.x1 - item.x0]), items[0].y);
  const line = { ...around(parts), size, y: base, runs: [], gaps: [] };
  const zones = findZones(letters, fractions, base, size);
  const inZones = zones.flatMap((zone) => zone.items);
  const plain = items.filter((item) => !inZones.includes(item));
  const words = plain.map((item) => item.text).join('').match(WORDS)?.length ?? 0;
  const zoneWidth = sum(zones.map((zone) => zone.x1 - zone.x0));
  if (zones.length && (words < 2 || zoneWidth > (line.x1 - line.x0) * 0.6)) {
    line.picture = true; // the whole line is a formula
    return line;
  }
  let end = null; // the right edge of the last thing on the line
  const isSpace = (item) => end !== null && !item.glued && (item.x0 - end > size * 0.2 || (item.space && !/^[,.;:)\]]/.test(item.text)));
  for (const thing of [...plain, ...zones].sort((a, b) => a.x0 - b.x0)) {
    if (end !== null && thing.x0 - end > size * 1.1) line.gaps.push([end, thing.x0]);
    if (thing.items) {
      // the line of a fraction and the long line of a root are drawn, they are not letters
      const drawn = rules.filter((rule) => side(rule, thing) > 0 && rule.top > thing.top - size * 0.4 && rule.bottom < thing.bottom + size * 0.2);
      const whole = around([thing, ...drawn]);
      line.runs.push({ text: thing.items.some((item) => item.space || item.spaced) || thing.x0 - end > size * 0.15 ? ' ' : '' });
      line.runs.push({ cut: cutOf(whole, 0.8), down: (whole.bottom + 0.8 - base) / size, em: size });
    } else {
      const shift = base - thing.y;
      const small = thing.size < size * 0.86 && Math.abs(shift) > size * 0.08;
      line.runs.push({
        text: (isSpace(thing) ? ' ' : '') + thing.text.replace(/\s+/g, ' '),
        bold: thing.font.bold, italic: thing.font.italic, mono: thing.font.mono,
        sup: small && shift > 0, sub: small && shift < 0,
      });
    }
    end = thing.x1;
  }
  line.text = line.runs.map((run) => run.text ?? '\uFFFC').join('').trim();
  line.mono = items.every((item) => item.font.mono) && items.some((item) => /\p{L}/u.test(item.text));
  line.bold = items.every((item) => item.font.bold);
  line.indented = line.x0 - (items[0].beside ?? 0);
  line.words = words;
  return line;
}

function toLines(stream, rules) {
  const lines = [];
  let open = null;
  const fractions = stream.filter((piece) => piece.y !== undefined);
  for (const piece of [...stream].sort((a, b) => a.top - b.top || a.x0 - b.x0)) {
    if (piece.y !== undefined) continue;
    if (!piece.items) {
      lines.push({ ...piece, figure: true });
      open = null;
      continue;
    }
    const height = Math.min(piece.bottom - piece.top, open ? open.bottom - open.top : Infinity);
    if (open && overlap(open, piece) > height * 0.3) {
      open.parts.push(piece);
      Object.assign(open, around(open.parts));
    } else {
      open = { parts: [piece], ...around([piece]) };
      lines.push(open);
    }
  }
  // a fraction is higher than its line, so it looks for a line at the height of its middle
  const alone = [];
  for (const fraction of fractions) {
    // a small one can be a power, it stands higher right after a big letter. less than 1 = near enough
    const isPower = (item) => item.size * 0.86 > fraction.size && Math.abs(fraction.x0 - item.x1) < item.size * 0.5;
    const distance = (line) => Math.min(...line.parts.flatMap((part) => part.items)
      .map((item) => Math.abs(item.y - fraction.y) / (isPower(item) ? item.size * 0.6 : fraction.size * 0.4)));
    const [best] = lines.filter((line) => !line.figure).map((line) => [distance(line), line]).sort((a, b) => a[0] - b[0]);
    if (best && best[0] < 1) best[1].parts.push(fraction);
    else alone.push({ parts: [fraction], ...around([fraction]) });
  }
  return [...lines, ...alone].sort((a, b) => a.top - b.top).map((line) => (line.figure ? line : toLine(line.parts, rules)));
}

// ---------- blocks ----------

// is there one empty place that goes through all the lines?
const sameGap = (rows) => rows[0].gaps.some(([from, to]) => {
  for (const { gaps } of rows.slice(1)) {
    const gap = gaps.find((g) => Math.min(g[1], to) - Math.max(g[0], from) > 4);
    if (!gap) return false;
    [from, to] = [Math.max(gap[0], from), Math.min(gap[1], to)];
  }
  return true;
});

// a line without words close to a formula is a part of it: the powers of a high formula, or its second floor.
// a line that stands inside the height of a formula is a part of it too, whatever it says
function joinFormulas(lines) {
  const isPart = (line) => line.words === 0 && !line.mono && (/[\d=+−×÷·()<>√∫∑]/.test(line.text) || line.text.length < 4);
  for (let changed = true; changed;) {
    changed = false;
    for (const [i, line] of lines.entries()) {
      if (line.picture || line.figure) continue;
      const least = isPart(line) ? -0.25 : 0.3;
      const near = lines.some((other) => other.picture && overlap(other, line) > line.size * least && side(other, line) > -line.size * 2);
      if (!near) continue;
      lines[i] = { ...around([line]), size: line.size, picture: true };
      changed = true;
    }
  }
  return lines;
}

// the last check: a line of a fraction or a root, or a big sign, that is in no picture. without it the text would say
// something else, so all the lines that it touches become a picture
function keepSigns(lines, items, rules, width) {
  const isIn = (x, y) => lines.some((line) => {
    const cuts = line.picture || line.figure ? [cutOf(line, -0.5)] : line.runs.flatMap((run) => run.cut ?? []);
    return cuts.some((cut) => x > cut.x - 1 && x < cut.x + cut.width + 1 && y > cut.y - 1 && y < cut.y + cut.height + 1);
  });
  const bands = [];
  for (const rule of rules) {
    if (rule.x1 - rule.x0 > width * 0.45 || isIn((rule.x0 + rule.x1) / 2, rule.top)) continue;
    const near = items.filter((item) => item.text.trim() && side(item, rule) > 1);
    const over = near.filter((item) => item.y < rule.top - item.size * 0.38 && item.y > rule.top - item.size * 0.9);
    const under = near.filter((item) => item.y > rule.bottom + item.size * 0.5 && item.y < rule.bottom + item.size * 1.3);
    const sign = items.find((item) => hasSign(item) && Math.abs(item.x1 - rule.x0) < item.size * 0.3 && Math.abs(item.y - rule.top) < item.size * 1.2);
    if (!under.length || (!over.length && !sign)) continue; // a line under words, or between a page and its notes
    const { size } = under[0];
    bands.push({ x0: rule.x0, x1: rule.x1, top: rule.top - (over.length ? size * 0.6 : 0), bottom: rule.bottom + size * 0.9, size });
  }
  for (const item of items) {
    if (!BIG_SIGN.test(item.font.name) || !item.text.trim() || isIn((item.x0 + item.x1) / 2, item.y + 2)) continue;
    bands.push({ x0: item.x0, x1: item.x1, top: item.y, bottom: item.y + item.size, size: item.size });
  }
  return lines.map((line) => {
    const isLost = line.runs && bands.some((band) => side(line, band) > -band.size && overlap(line, band) > band.size * 0.2);
    return isLost ? { ...around([line]), size: line.size, picture: true } : line;
  });
}

// three lines or more with the same empty places are a table
function joinTables(lines) {
  const result = [];
  for (let i = 0; i < lines.length; i++) {
    let to = i;
    while (lines[to]?.gaps?.length && !lines[to].mono && (to === i || lines[to].top - lines[to - 1].bottom < lines[to].size * 1.6)) to++;
    const rows = lines.slice(i, to);
    const wide = rows.filter((row) => row.gaps.length > 1).length;
    const isContents = rows.filter((row) => row.gaps.length === 1 && /[\dxvi]$/.test(row.text ?? '')).length > rows.length / 2 && !rows.some((row) => row.picture) && wide < rows.length / 2;
    const isList = rows.some((row) => ITEM.test(row.text ?? ''));
    if (rows.length >= 3 && !isContents && !isList && (wide >= rows.length / 2 || sameGap(rows))) {
      result.push({ ...around(rows), size: rows[0].size, picture: true });
      i = to - 1;
    } else result.push(lines[i]);
  }
  return result;
}

const END = /[.!?:;…]["'»”’)\]]*$/;
const ITEM = /^(?:[•▪◦‣●■–—]\s|\(?\d{1,2}[.)]\s|[a-zа-яә]\)\s)/iu;
const hasPages = (text) => /(?:\.\s?){3,}\s*[\divxlc]+$/i.test(text); // "Chapter ........ 12"

// the runs of two lines together. a word that was divided at the end of a line is one word again
export function joinRuns(first, second, keepHyphen = () => false) {
  const runs = first.map((run) => ({ ...run }));
  const next = second.map((run) => ({ ...run }));
  const last = runs.findLast((run) => run.text !== '');
  const start = next.find((run) => run.text !== '');
  if (last?.text === undefined || start?.text === undefined) return [...runs, { text: ' ' }, ...next];
  last.text = last.text.trimEnd();
  start.text = start.text.trimStart();
  const [, head] = last.text.match(/(\p{L}+)[-‐\u00AD]$/u) ?? [];
  const [tail] = start.text.match(/^\p{Ll}+/u) ?? [];
  if (head && tail) {
    if (last.text.endsWith('\u00AD') || !keepHyphen(`${head}-${tail}`)) last.text = last.text.slice(0, -1);
  } else if (!/[-‐/—]$/.test(last.text) || /\s[-‐—]$/.test(last.text)) {
    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF]/u;
    if (!cjk.test(last.text.at(-1) ?? '') || !cjk.test(start.text[0] ?? '')) last.text += ' ';
  }
  return [...runs, ...next];
}

const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

// a picture of a formula must not show pieces of the lines over and under it
function withoutNeighbours({ x, y, width, height }, lines) {
  let [top, bottom] = [y, y + height];
  const space = height * 0.35;
  for (const line of lines) {
    if (line.x1 < x || line.x0 > x + width) continue;
    if (line.top < y && line.bottom > top && line.bottom < y + space) top = line.bottom;
    if (line.bottom > y + height && line.top < bottom && line.top > y + height - space) bottom = line.top;
  }
  return { x, y: top, width, height: bottom - top };
}

function toBlocks(lines, body, keepHyphen) {
  const blocks = [];
  const texts = lines.filter((line) => line.text !== undefined);
  const column = lines.length ? around(lines) : null;
  // most lines of a book begin and end at the same places
  const left = mostly(texts.map((line) => [Math.round(line.indented), line.x1 - line.x0]), column?.x0);
  const right = mostly(texts.map((line) => [Math.round(line.x1), line.x1 - line.x0]), column?.x1);
  const steps = texts.slice(1).map((line, i) => line.y - texts[i].y).filter((step) => step > 0 && step < body * 2.5);
  const step = middle(steps) ?? body * 1.3;
  let before = null; // the line before this one
  let block = null; // the paragraph that is open

  for (const line of lines) {
    if (line.figure || line.picture) {
      const last = blocks.at(-1);
      // two lines of one formula are one picture
      if (line.picture && last?.type === 'cut' && last.line.picture && line.top - last.line.bottom < line.size * 0.9) {
        last.line = { ...around([last.line, line]), size: line.size, picture: true };
        last.cut = cutOf(last.line, 2);
      } else blocks.push({ type: 'cut', cut: cutOf(line, line.figure ? 1 : 2), em: body, photo: line.photo, line });
      before = null;
      block = null;
      continue;
    }
    const size = line.size / body;
    const shift = line.indented - left;
    const rest = right - line.x1;
    const centered = shift > body * 1.2 && rest > body * 1.2 && Math.abs(shift - rest) < Math.max(body * 1.5, (shift + rest) * 0.12);
    const short = line.text.length < 160 && /\p{L}/u.test(line.text);
    const isTitle = short && (size > 1.14 || (line.bold && size > 0.95 && rest > body && !END.test(line.text)));
    const type = line.mono ? 'code' : isTitle ? 'title' : size < 0.9 ? 'small' : 'text';
    const near = before && block?.type === type && Math.abs(before.size - line.size) < body * 0.12
      && line.y - before.y < Math.max(step * 1.35, line.size * 1.45);
    let same = near;
    if (near && type !== 'code' && type !== 'title') {
      const pulled = line.indented - before.indented; // more to the right than the line before
      const endsEarly = right - before.x1 > (right - left) * 0.12;
      if (ITEM.test(line.text) && (endsEarly || END.test(before.text) || block.item)) same = false;
      else if (hasPages(before.text) || (before.gaps.length && line.gaps.length)) same = false;
      else if (centered !== Boolean(block.centered) && !(block.lines === 1 && centered)) same = false;
      else if (pulled > body * 0.7 && !(block.item && block.lines === 1) && !centered) same = false;
      else if (endsEarly && !centered && END.test(before.text)) same = false;
    }
    if (same) {
      block.runs = type === 'code'
        ? [...block.runs, { text: `\n${' '.repeat(Math.max(0, Math.round((line.x0 - block.x0) / (line.size * 0.6))))}` }, ...line.runs]
        : joinRuns(block.runs, line.runs, keepHyphen);
      block.lines++;
      if (!centered) block.centered = false;
      block.short = rest > (right - left) * 0.12;
    } else {
      block = {
        type, runs: line.runs, lines: 1, x0: line.x0, centered, size, top: line.top, item: ITEM.test(line.text),
        first: shift > body * 0.7 && !centered, short: rest > (right - left) * 0.12,
      };
      blocks.push(block);
    }
    before = line;
  }
  for (const block of blocks) if (block.line?.picture) block.cut = withoutNeighbours(block.cut, texts);
  return blocks;
}

// ---------- the numbers and titles on the edges of pages ----------

const plainText = (line) => line.map((item) => item.text).join(' ').replace(/\s+/g, ' ').trim();

// the first and the last two lines of a page: [{ text, y, items }]
function edgesOf(page) {
  const rows = [];
  for (const item of page.items.filter(({ text }) => text.trim()).sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - item.y) < 3) row.items.push(item);
    else rows.push({ y: item.y, items: [item] });
  }
  for (const row of rows) row.text = plainText(row.items.sort((a, b) => a.x0 - b.x0));
  if (rows.length < 4) return rows.length === 1 ? rows : [rows[0], rows.at(-1)].filter(Boolean);
  return [...rows.slice(0, 2), ...rows.slice(-2)];
}

const numbersOf = (text) => [text.match(/^\W*(\d+)\b/)?.[1], text.match(/\b(\d+)\W*$/)?.[1]].filter(Boolean).map(Number);

// near = the pages before and after this one: [{ page, distance }]. gives the items that repeat on them
export function findEdges(page, near) {
  const found = new Set();
  const others = near.map(({ page: other, distance }) => ({ distance, rows: edgesOf(other) }));
  // the last thing on a page can be the lower half of a fraction: "4a" is not page 4
  const isHalf = (item) => page.graphics.some((g) => g.bottom - g.top < 1.5 && g.x1 - g.x0 < page.width * 0.3 && side(g, item) > 1
    && ((item.y - g.bottom > item.size * 0.4 && item.y - g.bottom < item.size * 1.3) || (g.top - item.y > item.size * 0.35 && g.top - item.y < item.size * 0.8)));
  for (const row of edgesOf(page)) {
    if (row.text.length > 120 || row.items.some(isHalf)) continue;
    const numbers = numbersOf(row.text);
    const bare = row.text.replace(/\d+/g, '#');
    const repeats = others.some(({ rows, distance }) => rows.some((other) => Math.abs(other.y - row.y) < 4 && (
      (bare === other.text.replace(/\d+/g, '#') && /\p{L}{3}|\p{Lo}/u.test(bare)) // not the "n" or "dx" of a fraction
      || numbersOf(other.text).some((number) => numbers.includes(number - distance)))));
    if (repeats) for (const item of row.items) found.add(item);
  }
  return found;
}

// ---------- drawings ----------

// lines and shapes that are near each other are one drawing
function toFigures(page, body) {
  const { width, height } = page;
  const isRule = (g) => Math.min(g.x1 - g.x0, g.bottom - g.top) < 1.5;
  const letters = (area) => sum(page.items.filter((item) => item.x0 >= area.x0 - 1 && item.x1 <= area.x1 + 1 && item.y > area.top && item.y < area.bottom + 1)
    .map((item) => item.text.trim().length));
  const shapes = page.graphics.filter((g) => {
    const [w, h] = [g.x1 - g.x0, g.bottom - g.top];
    if (w > width * 0.9 && h > height * 0.9) return false; // the paper itself
    return g.photo ? w > 4 && h > 4 && letters(g) < 200 : !(isRule(g) && h < 1.5) && letters(g) < 150; // colored places under the text
  });
  const figures = [];
  for (const shape of shapes) {
    const figure = { ...shape, parts: 1 };
    for (let i = figures.length - 1; i >= 0; i--) {
      if (side(figures[i], figure) < -6 || overlap(figures[i], figure) < -6) continue;
      Object.assign(figure, around([figure, figures[i]]), { parts: figure.parts + figures[i].parts, photo: figure.photo && figures[i].photo });
      figures.splice(i, 1);
      i = figures.length; // it is bigger now, so all are asked again
    }
    figures.push(figure);
  }
  return figures.filter((f) => f.x1 - f.x0 > body * 2 && f.bottom - f.top > body * 2 && (f.photo || f.parts > 2) && letters(f) < 250);
}

// page = { width, height, items: [{ text, x0, x1, y, size, font: { name, bold, italic, mono } }], graphics: [{ x0, x1, top, bottom, photo }] }
export function pageBlocks(page, { near = [], body = bodySize([page]), keepHyphen } = {}) {
  const edges = findEdges(page, near);
  const items = page.items.filter((item) => !edges.has(item));
  const figures = toFigures({ ...page, items }, body);
  const inFigure = (item) => figures.find((f) => (item.x0 + item.x1) / 2 > f.x0 - 2 && (item.x0 + item.x1) / 2 < f.x1 + 2 && item.y > f.top && item.y < f.bottom + item.size * 0.5);
  const take = (figure, item) => Object.assign(figure, around([figure, box(item)]));
  let free = items.filter((item) => {
    const figure = item.text.trim() && inFigure(item);
    if (figure) take(figure, item); // letters on a drawing, they can stand out a little
    return !figure;
  });
  // the names of points stand around a drawing
  const isAlone = (item) => !items.some((other) => other !== item && other.text.trim().length > 3 && Math.abs(other.y - item.y) < body * 0.5);
  free = free.filter((item) => {
    if (!item.text.trim() || item.text.trim().length > 3) return true;
    const figure = figures.find((f) => side(f, item) > -body * 1.5 && overlap(f, box(item)) > -body * 1.2);
    if (!figure || !isAlone(item)) return true;
    take(figure, item);
    return false;
  });
  const rules = page.graphics.filter((g) => !g.photo && g.bottom - g.top < 1.5);
  const text = free.map((item) => ({ ...item }));
  // the line of a drawn root takes the place of the usual one
  const drawn = drawnRoots(page.graphics, text, page.width);
  const lines = [...rules.filter((rule) => !drawn.some((root) => root.x0 === rule.x0 && root.top === rule.top)), ...drawn];
  splitAtRoots(text, lines, page.width);
  toRoots(text, lines, page.width);
  const fractions = toFractions(text, rules, page.width);
  const roots = freeRoots(text);
  const signs = toSigns(text);
  const pieces = [...toRaised(toPieces(text), signs), ...fractions, ...roots, ...signs, ...figures];
  return toStreams(pieces).flatMap((stream) => {
    fixBigLetters(stream, body);
    return toBlocks(joinTables(joinFormulas(keepSigns(toLines(stream, rules), text, rules, page.width))), body, keepHyphen);
  });
}

const textOf = (block) => block.runs.map((run) => run.text ?? '\uFFFC').join('').trim();

// the last paragraph of a page goes on at the top of the next one
export function goesOn(block, next) {
  if (block?.type !== 'text' || next?.type !== 'text' || next.item || block.centered || next.centered) return false;
  if (/^\p{Ll}/u.test(textOf(next))) return !END.test(textOf(block)) || !block.short;
  return !END.test(textOf(block)) && !next.first && !block.short;
}
