// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// npm run check, before every release: are there known holes in the code of other people that Maqros brings along?
// Rust and npm packages, and the libraries that lie as files in client/public (scripts/bundled.json).
// Needs the internet and cargo-audit (cargo install cargo-audit). Only names and versions of the libraries are sent.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { libraries, known } = JSON.parse(fs.readFileSync(path.join(root, 'scripts/bundled.json'), 'utf8'));
const problems = [];
const notes = [];
const reasons = new Map(known.flatMap(({ ids, why }) => ids.map((id) => [id, why])));
const met = new Set();

const run = (command, ...args) => new Promise((resolve) => {
  execFile(command, args, { cwd: root, maxBuffer: 1 << 26 }, (error, stdout, stderr) => resolve({ stdout, stderr: stderr || error?.message }));
});

async function ask(url, body) {
  const answer = await fetch(url, { signal: AbortSignal.timeout(30000), ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  if (!answer.ok) throw new Error(`${new URL(url).host} answered ${answer.status}`);
  return answer.json();
}

function found(where, id, text) {
  met.add(id);
  if (!reasons.has(id)) problems.push(`${where}: ${id} ${text.replace(/\s+/g, ' ').slice(0, 140)}`);
}

async function rust(lock) {
  const { stdout, stderr } = await run('cargo', 'audit', '--json', '--file', lock);
  if (!stdout) throw new Error(stderr);
  const report = JSON.parse(stdout);
  for (const { advisory, package: { name, version } } of report.vulnerabilities.list) found(`${lock}, ${name} ${version}`, advisory.id, advisory.title);
  const warnings = Object.entries(report.warnings).flatMap(([kind, list]) => list.map((item) => `${item.package.name} (${kind})`));
  if (warnings.length) notes.push(`${lock}: ${[...new Set(warnings)].join(', ')}`);
}

async function npm(folder) {
  const { stdout, stderr } = await run('npm', 'audit', '--json', '--prefix', folder);
  const report = JSON.parse(stdout || '{}');
  if (!report.vulnerabilities) throw new Error(report.message || stderr);
  for (const { name, severity, via } of Object.values(report.vulnerabilities)) {
    for (const hole of via) if (hole.url) found(`${folder}, ${name}`, hole.url.split('/').pop(), `${severity}: ${hole.title}`);
  }
}

// osv.dev knows packages by a version and code in C by a commit
async function holes(name, query) {
  for (let page; ;) {
    const { vulns = [], next_page_token: next } = await ask('https://api.osv.dev/v1/query', { ...query, page_token: page });
    for (const { id, summary, details } of vulns) found(name, id, summary || details || '');
    if (!next) return;
    page = next;
  }
}

async function newest({ name, version, release, tag }) {
  const { tag_name: last } = await ask(`https://api.github.com/repos/${release}/releases/latest`);
  if (last !== tag) notes.push(`${name} ${version}: there is a newer one, ${last}`);
}

// a file that was changed or added without a line in the list would never be checked
function files() {
  const all = Object.assign({}, ...libraries.map((library) => library.files));
  const folder = path.join(root, 'client/public');
  for (const [file, sum] of Object.entries(all)) {
    const place = path.join(folder, file);
    if (!fs.existsSync(place)) problems.push(`${file} is in the list, but not in client/public`);
    else if (createHash('sha256').update(fs.readFileSync(place)).digest('hex') !== sum) problems.push(`${file} is not the file from the list`);
  }
  for (const file of fs.readdirSync(folder, { recursive: true })) {
    if (file.endsWith('.wasm') && !all[file.split(path.sep).join('/')]) problems.push(`${file} is not in scripts/bundled.json`);
  }
}

const checks = {
  'the files': files,
  ...Object.fromEntries(['Cargo.lock', ...libraries.flatMap(({ lock }) => lock ?? [])].map((lock) => [lock, () => rust(lock)])),
  ...Object.fromEntries(['client', 'server'].map((folder) => [`npm, ${folder}`, () => npm(folder)])),
};
for (const library of libraries) {
  const { name, version, commit, release, look, npm: packages = [] } = library;
  if (commit) checks[name] = () => holes(`${name} ${version}`, { commit });
  if (release) checks[`${name}, the newest version`] = () => newest(library);
  if (look) notes.push(`${name} ${version}: no list of holes, look by yourself: ${look}`);
  for (const item of packages) {
    const at = item.lastIndexOf('@');
    checks[item] = () => holes(item, { version: item.slice(at + 1), package: { name: item.slice(0, at), ecosystem: 'npm' } });
  }
}
// a check that could not run is a problem too, not a silent "all is well"
await Promise.all(Object.entries(checks).map(async ([name, check]) => {
  try {
    await check();
  } catch (error) {
    problems.push(`${name} was not checked: ${error.message.split('\n')[0]}`);
  }
}));

for (const { ids, why } of known) {
  const still = ids.filter((id) => met.has(id));
  if (still.length) notes.push(`${still.length} known and accepted: ${why}`);
  if (still.length < ids.length) notes.push(`not found any more, take out of the list: ${ids.filter((id) => !met.has(id)).join(', ')}`);
}
console.log(libraries.map(({ name, version }) => `${name} ${version}`).join(', '));
for (const note of notes.sort()) console.log(`  ${note}`);
for (const problem of problems.sort()) console.error(`✖ ${problem}`);
console.log(problems.length ? `${problems.length} to look at` : '✔ nothing new');
process.exitCode = problems.length ? 1 : 0;
