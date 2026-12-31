// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// LZX, the compression inside .chm. one call unpacks one piece that doesn't need the pieces before it
const FRAME = 0x8000;
const LENGTHS = 249;

// how many extra bits a distance has, and where the distances of every slot begin
const EXTRA = Array.from({ length: 50 }, (_, slot) => (slot < 4 ? 0 : Math.min(17, (slot >> 1) - 1)));
const BASE = [0];
for (const bits of EXTRA) BASE.push(BASE.at(-1) + 2 ** bits);

const broken = () => new Error('The compressed data is broken');

function bitReader(data) {
  let at = 0;
  let buffer = 0;
  let count = 0;
  const need = (n) => {
    while (count < n) {
      if (at > data.length + 8) throw broken();
      buffer = ((buffer & ((1 << count) - 1)) << 16) | ((data[at + 1] ?? 0) << 8) | (data[at] ?? 0);
      at += 2;
      count += 16;
    }
  };
  const read = (n) => {
    if (n > 16) return read(n - 16) * 65536 + read(16);
    need(n);
    count -= n;
    return (buffer >>> count) & ((1 << n) - 1);
  };
  return {
    read,
    symbol({ bits, symbols, lengths }) {
      if (!bits) throw broken();
      need(bits);
      const symbol = symbols[(buffer >>> (count - bits)) & ((1 << bits) - 1)];
      if (!lengths[symbol]) throw broken();
      count -= lengths[symbol];
      return symbol;
    },
    alignFrame() {
      count &= 16;
    },
    // plain bytes follow, they begin at the next whole word
    toBytes() {
      if (!count) at += 2;
      if (count > 16) at -= 2;
      count = 0;
    },
    number() {
      at += 4;
      return (data[at - 4] | (data[at - 3] << 8) | (data[at - 2] << 16) | (data[at - 1] << 24)) >>> 0;
    },
    bytes(n) {
      if (at + n > data.length) throw broken();
      at += n;
      return data.subarray(at - n, at);
    },
    skipOdd() {
      at += at & 1;
    },
  };
}

// every possible beginning of the bits -> its symbol
function tree(lengths) {
  const bits = lengths.reduce((most, length) => Math.max(most, length), 0);
  const symbols = new Uint16Array(1 << bits);
  let at = 0;
  for (let length = 1; length <= bits; length++) {
    for (let symbol = 0; symbol < lengths.length; symbol++) {
      if (lengths[symbol] !== length) continue;
      const next = at + (1 << (bits - length));
      if (next > symbols.length) throw broken();
      symbols.fill(symbol, at, next);
      at = next;
    }
  }
  // lengths change with the next block, this tree must not
  return { bits, symbols, lengths: lengths.slice() };
}

// the lengths of a tree are packed too, as differences from the tree before
function readLengths(input, lengths, from, to) {
  const small = tree(Uint8Array.from({ length: 20 }, () => input.read(4)));
  const changed = (at, code) => (lengths[at] - code + 17) % 17;
  for (let i = from; i < to;) {
    const code = input.symbol(small);
    let repeat = 1;
    let value;
    if (code === 17) [repeat, value] = [input.read(4) + 4, 0];
    else if (code === 18) [repeat, value] = [input.read(5) + 20, 0];
    else if (code === 19) {
      repeat = input.read(1) + 4;
      value = changed(i, input.symbol(small));
    } else value = changed(i, code);
    if (i + repeat > to) throw broken();
    lengths.fill(value, i, i + repeat);
    i += repeat;
  }
}

// windowBits: 15 to 21, size: how many bytes come out
export function unpackLzx(data, windowBits, size) {
  const slots = { 20: 42, 21: 50 }[windowBits] ?? windowBits * 2;
  const out = new Uint8Array(Math.ceil(size / FRAME) * FRAME); // the last frame is often filled up with zeros
  const input = bitReader(data);
  const mainLengths = new Uint8Array(256 + slots * 8);
  const lengthLengths = new Uint8Array(LENGTHS);
  let recent = [1, 1, 1];
  let main;
  let longer;
  let aligned;
  let type = 0;
  let left = 0;
  let at = 0;

  // a hint for programs (.exe), a book has none
  if (input.read(1)) input.read(32);

  while (at < size) {
    const frameEnd = at + FRAME;
    while (at < Math.min(size, frameEnd)) {
      if (!left) {
        if (type === 3) input.skipOdd();
        type = input.read(3);
        left = input.read(24);
        if (type < 1 || type > 3 || !left) throw broken();
        if (type === 3) {
          input.toBytes();
          recent = [input.number(), input.number(), input.number()];
        } else {
          if (type === 2) aligned = tree(Uint8Array.from({ length: 8 }, () => input.read(3)));
          readLengths(input, mainLengths, 0, 256);
          readLengths(input, mainLengths, 256, mainLengths.length);
          main = tree(mainLengths);
          readLengths(input, lengthLengths, 0, LENGTHS);
          longer = tree(lengthLengths);
        }
      }
      const start = at;
      const stop = Math.min(frameEnd, at + left);
      if (type === 3) {
        out.set(input.bytes(stop - at), at);
        at = stop;
      }
      while (at < stop) {
        const symbol = input.symbol(main);
        if (symbol < 256) {
          out[at++] = symbol;
          continue;
        }
        let length = (symbol & 7) + 2;
        if (length === 9) length += input.symbol(longer);
        const slot = (symbol - 256) >> 3;
        let distance;
        if (slot < 3) {
          distance = recent[slot];
          recent[slot] = recent[0];
          recent[0] = distance;
        } else {
          const extra = EXTRA[slot];
          let more;
          if (type === 2 && extra >= 3) more = input.read(extra - 3) * 8 + input.symbol(aligned);
          else more = input.read(extra);
          distance = BASE[slot] + more - 2;
          recent = [distance, recent[0], recent[1]];
        }
        if (distance > at || distance < 1 || at + length > stop) throw broken();
        for (const end = at + length; at < end; at++) out[at] = out[at - distance];
      }
      left -= at - start;
    }
    if (type !== 3) input.alignFrame();
  }
  return out.subarray(0, size);
}
