// The window, and what the app inside it may ask for. Everything about Habbo and openclient is in app/, which is
// updated on its own: this part should not have to change.
import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, protocol, session, shell as system } from 'electron';
import { Bundles } from './bundles.js';
import { buildMenu } from './menu.js';
import { request } from './request.js';
import { applyRules } from './rules.js';
import { API } from './signed.js';
import { attempt, readJson, writeJson } from './store.js';
import { partitionOf, Tabs } from './tabs.js';

const BAR = 44;
const HOME = 'launcher://app/index.html';
const INK = '#0b0b0b';

const data = app.getPath('userData');
app.setPath('userData', process.env.LAUNCHER_DATA ?? (app.isPackaged ? data : `${data}-dev`));
if (!app.requestSingleInstanceLock()) app.exit();
protocol.registerSchemesAsPrivileged([{ scheme: 'launcher', privileges: { standard: true, secure: true } }]);
// Sites judge a browser by its name, and Electron's says what it is built with instead of what it is.
app.userAgentFallback = app.userAgentFallback.replace(
  / (?!Mozilla|AppleWebKit|Chrome|Safari)[\w.-]+\/[\d.]+(?= Chrome| Safari)/g,
  '',
);

let window = null;
let tabs = null;

function open(bundles) {
  const file = join(app.getPath('userData'), 'window.json');
  const { width, height } = readJson(file, { width: 1280, height: 820 });
  window = new BrowserWindow({
    width,
    height,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: INK,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 16, y: 15 },
    titleBarOverlay: process.platform === 'darwin' ? false : { color: INK, symbolColor: '#ffffff', height: BAR },
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, spellcheck: false },
  });
  const contents = window.webContents;
  const emit = (name, detail) => contents.isDestroyed() || contents.send('event', name, detail);
  tabs = new Tabs(window, emit);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  window.on('resize', () => tabs.layout());
  window.on('close', () => attempt(() => writeJson(file, window.getNormalBounds())));
  window.on('closed', () => app.quit());
  bundles.watch(contents, () => contents.isDestroyed() || contents.reloadIgnoringCache());
  buildMenu((command, focused) => {
    if (!focused || focused === window) emit('command', command);
    else if (command === 'close') focused.close();
  });
  window.loadURL(HOME);
}

// What the app can call. A profile is a name for a cookie jar of its own.
function commands(bundles) {
  const state = join(app.getPath('userData'), 'state.json');
  return {
    ready: () => (bundles.confirm(), { api: API, shell: app.getVersion(), platform: process.platform }),
    load: () => readJson(state, null),
    save: (value) => writeJson(state, value),
    request: (profile, options) => request(session.fromPartition(partitionOf(profile)), options),
    rules: (profile, list) => applyRules(session.fromPartition(partitionOf(profile)), list),
    open: (options) => tabs.open(options),
    show: (id) => tabs.show(id),
    close: (id) => tabs.close(id),
    go: (id, where) => tabs.go(id, where),
    mute: (id, muted) => tabs.mute(id, muted),
    evaluate: (id, code) => tabs.evaluate(id, code),
    clear: async (profile, storages) => {
      const jar = session.fromPartition(partitionOf(profile));
      if (!storages) await jar.clearCache();
      await jar.clearStorageData(storages ? { storages } : undefined);
    },
    external: (address) => /^https:\/\//.test(address) && system.openExternal(address),
  };
}

app.whenReady().then(async () => {
  const bundles = new Bundles({ api: API, folder: join(app.getPath('userData'), 'app') });
  bundles.pick();
  protocol.handle('launcher', (incoming) => bundles.serve(incoming.url));
  const known = commands(bundles);
  ipcMain.handle('call', (event, name, args) => {
    if (event.sender !== window.webContents || !event.senderFrame?.url.startsWith('launcher://app/'))
      throw new Error('not allowed');
    if (!Object.hasOwn(known, name)) throw new Error(`there is no ${name}`);
    return known[name](...args);
  });
  ipcMain.on('seed', (event, origin) => (event.returnValue = tabs?.seed(event.sender, origin) ?? null));
  ipcMain.on('state', (event, name, detail) => tabs?.report(event.sender, name, detail));
  open(bundles);
  bundles.update();
});
app.on('second-instance', () => {
  if (window?.isMinimized()) window.restore();
  window?.focus();
});
