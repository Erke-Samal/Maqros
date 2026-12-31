// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// npm run check:private -- <file or folder>…, before a build is given to people: is the name of the user
// or a folder of this computer inside? An apk is unpacked with unzip. Nothing is sent anywhere.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const home = os.homedir();
const user = os.userInfo().username;
// the name alone is not enough: a library can have the same one
const words = [...new Set([home, root, `/home/${user}`, `/Users/${user}`, `\\Users\\${user}`])];
// a packed file hides its text, "nothing found" in it would be a lie
const PACKED = /\.(AppImage|deb|rpm|xz|zst|exe|msi|dmg)$/i;
const ZIP = /\.(apk|aab|zip|jar)$/i;

const found = [];
const packed = [];
let seen = 0;

function look(name, bytes) {
  seen += 1;
  for (const word of words) {
    // Windows programs keep text in two bytes for a letter
    if (bytes.includes(word) || bytes.includes(Buffer.from(word, 'utf16le'))) found.push(`${name}: ${word}`);
  }
}

function open(file) {
  if (ZIP.test(file)) {
    const unzip = (...args) => execFileSync('unzip', args, { maxBuffer: 1 << 30 });
    for (const name of unzip('-Z1', file).toString().split('\n')) {
      // [ and * mean something to unzip
      if (name && !name.endsWith('/')) look(`${file} → ${name}`, unzip('-p', file, name.replace(/[[\]*?\\]/g, '\\$&')));
    }
  } else if (file.endsWith('.gz')) look(file, gunzipSync(fs.readFileSync(file)));
  else if (PACKED.test(file)) packed.push(file);
  else look(file, fs.readFileSync(file));
}

const places = process.argv.slice(2);
if (!places.length) {
  console.error('Which file or folder? npm run check:private -- target/release/maqros');
  process.exit(2);
}
for (const place of places) {
  const files = fs.statSync(place).isDirectory()
    ? fs.readdirSync(place, { recursive: true, withFileTypes: true }).filter((item) => item.isFile()).map((item) => path.join(item.parentPath, item.name))
    : [place];
  files.forEach(open);
}

for (const file of packed) console.log(`not checked, it is packed: ${file}`);
for (const line of found) console.log(`private: ${line}`);
if (!seen) console.log('no file was checked');
else console.log(found.length ? `${found.length} found` : `nothing private in ${seen} files`);
if (found.length || !seen) process.exitCode = 1;
