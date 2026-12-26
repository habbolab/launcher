addEventListener(
  'keydown',
  (event) => {
    if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    const command = { 0: 'launcher', r: 'reload', w: 'close' }[event.key];
    const tab = /^[1-9]$/.test(event.key) && `tab ${event.key}`;
    if (!command && !tab) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    window.__TAURI_INTERNALS__.invoke('report', { name: 'command', detail: command ?? tab });
  },
  true,
);
