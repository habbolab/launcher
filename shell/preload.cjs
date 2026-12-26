const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shell', {
  call: (name, ...args) => ipcRenderer.invoke('call', name, args),
  on: (listener) => ipcRenderer.on('event', (_event, name, detail) => listener(name, detail)),
});
