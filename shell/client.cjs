const { contextBridge, ipcRenderer } = require('electron');

const seed = process.isMainFrame ? ipcRenderer.sendSync('seed', location.origin) : null;
if (seed) {
  for (const [store, values] of [
    [localStorage, seed.local],
    [sessionStorage, seed.session],
  ])
    for (const [key, value] of Object.entries(values ?? {}))
      value === null ? store.removeItem(key) : store.setItem(key, value);
  for (const [name, value] of Object.entries(seed.globals ?? {}))
    contextBridge.exposeInMainWorld(name, {
      ...value,
      report: (state, detail) => ipcRenderer.send('state', state, detail),
    });
}
