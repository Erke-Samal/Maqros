// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// starts the real app and controls its window over WebDriver. needs tauri-driver and WebKitWebDriver.
// the window opens on an invisible screen when kwin_wayland is installed, otherwise on yours
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '../..');
const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// a test that is stopped from outside must not leave its windows open
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(1));

export const APP = process.env.MAQROS_APP ?? path.join(process.env.CARGO_TARGET_DIR ?? path.join(root, 'target'), 'debug', 'maqros');

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer().on('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

async function until(check, ms, what) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return;
  throw new Error(`${what} did not start in ${ms / 1000} s`);
}

const endWithTest = (child) => process.once('exit', () => { try { process.kill(-child.pid); } catch { /* closed already */ } });

// the app allows only one window on a bus, so a test on the bus of the desktop would talk to your own open Maqros
async function startBus() {
  // the services of this bus get a folder of their own. in the common one two accessibility services can break each other
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'maqros-bus-'));
  const env = { ...process.env, XDG_RUNTIME_DIR: runtime };
  const child = spawn('dbus-daemon', ['--session', '--nofork', '--print-address=1'], { env, stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  endWithTest(child);
  // it stays after the test: the system mounts its documents inside, so it must never be deleted with everything in it
  const address = await new Promise((resolve, reject) => {
    child.once('error', reject).once('exit', () => reject(new Error('dbus-daemon did not start')));
    child.stdout.once('data', (data) => resolve(String(data).trim()));
  });
  child.stdout.destroy();
  child.unref();
  return { DBUS_SESSION_BUS_ADDRESS: address };
}

// one bus and one invisible screen for the whole test file
let place;
async function startPlace() {
  const bus = await startBus();
  return { ...bus, ...await startScreen(bus) };
}

async function startScreen(bus) {
  if (!process.env.XDG_RUNTIME_DIR || spawnSync('which', ['kwin_wayland']).status !== 0) return {};
  const socket = `maqros-test-${process.pid}`;
  const { WAYLAND_DISPLAY, DISPLAY, ...env } = process.env;
  const args = ['--virtual', '--width', '1400', '--height', '1000', '--no-lockscreen', '--no-global-shortcuts', '--socket', socket];
  const child = spawn('kwin_wayland', args, { env: { ...env, ...bus }, stdio: 'ignore', detached: true });
  endWithTest(child);
  child.unref();
  await until(() => fs.existsSync(path.join(process.env.XDG_RUNTIME_DIR, socket)), 10000, 'the invisible screen');
  return { WAYLAND_DISPLAY: socket, DISPLAY: undefined, GDK_BACKEND: 'wayland' };
}

// dataDir keeps everything the app writes, so a test never touches the real library
export async function openApp({ dataDir, args = [], env = {} }) {
  if (!dataDir) throw new Error('dataDir is required');
  if (!fs.existsSync(APP)) throw new Error(`build the app first, there is no ${APP}`);
  const [port, nativePort] = [await freePort(), await freePort()];
  const dirs = Object.fromEntries(['DATA', 'CONFIG', 'CACHE', 'STATE'].map((name) => [`XDG_${name}_HOME`, path.join(dataDir, 'xdg', name.toLowerCase())]));
  const appEnv = {
    ...process.env, ...await (place ??= startPlace()), ...dirs, PATH: `${process.env.PATH}:${cargoBin}`, MAQROS_DATA_DIR: dataDir,
    LC_ALL: 'C.UTF-8', LANGUAGE: 'en', // the tests look for the English texts
    ...env,
  };
  const driver = spawn('tauri-driver', ['--port', port, '--native-port', nativePort], {
    env: appEnv,
    stdio: ['ignore', 'ignore', process.env.VERBOSE ? 'inherit' : 'ignore'],
    detached: true,
  });
  let failed;
  driver.on('error', (error) => { failed = error; });
  const gone = new Promise((resolve) => { driver.once('close', resolve).once('error', resolve); });
  const kill = () => { try { process.kill(-driver.pid); } catch { /* closed already */ } };
  process.once('exit', kill);

  async function ask(method, url, body) {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    const { value } = await res.json();
    if (!res.ok) throw new Error(`${value.error}: ${value.message}`);
    return value;
  }

  try {
    await until(async () => {
      if (failed) throw failed;
      return fetch(`http://127.0.0.1:${port}/status`).then((r) => r.ok, () => false);
    }, 10000, 'tauri-driver');
    const { sessionId } = await ask('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: APP, args } } } });
    const session = `/session/${sessionId}`;
    await ask('POST', `${session}/timeouts`, { script: 60000 });
    return {
      bus: appEnv.DBUS_SESSION_BUS_ADDRESS,
      // js is the body of an async function, args are its arguments
      async run(js, ...args) {
        const script = `const done = arguments[arguments.length - 1];
          (async (...args) => { ${js} })(...[...arguments].slice(0, -1))
            .then((value) => done({ value }), (error) => done({ error: String(error) + ' ' + (error?.stack ?? '') }));`;
        const { value, error } = await ask('POST', `${session}/execute/async`, { script, args });
        if (error) throw new Error(error);
        return value;
      },
      // starts the program once more, like a click on a link in Obsidian. gives its exit code
      startAgain: (...again) => new Promise((resolve, reject) => {
        spawn(APP, again, { env: appEnv, stdio: 'ignore', timeout: 10000 }).once('error', reject).once('exit', resolve);
      }),
      goto: async (to) => ask('POST', `${session}/url`, { url: new URL(to, await ask('GET', `${session}/url`)).href }),
      screenshot: async (file) => fs.writeFileSync(file, Buffer.from(await ask('GET', `${session}/screenshot`), 'base64')),
      // a real press of the mouse: some things the engine allows only after one
      async press(selector) {
        const element = Object.values(await ask('POST', `${session}/element`, { using: 'css selector', value: selector }))[0];
        await ask('POST', `${session}/element/${element}/click`, {});
      },
      resize: (width, height) => ask('POST', `${session}/window/rect`, { width, height }),
      minimize: () => ask('POST', `${session}/window/minimize`, {}),
      async close() {
        await ask('DELETE', session).catch(() => {});
        kill();
        await gone;
      },
    };
  } catch (error) {
    kill();
    throw error;
  }
}
