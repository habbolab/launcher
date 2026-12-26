const { contextBridge, ipcRenderer } = require('electron');

const seed = process.isMainFrame ? ipcRenderer.sendSync('seed', location.origin) : null;
const report = (state, detail) => ipcRenderer.send('state', state, detail);
for (const [name, value] of Object.entries(seed?.globals ?? {}))
  contextBridge.exposeInMainWorld(name, { ...value, report });
