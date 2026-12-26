{
  const { invoke } = window.__TAURI_INTERNALS__;
  const missed = [];
  let tell = (...event) => missed.push(event);
  Object.defineProperty(window, 'shell', {
    value: Object.freeze({
      call: (name, ...args) => invoke('call', { name, args }),
      on: (listener) => {
        tell = listener;
        for (const event of missed.splice(0)) listener(...event);
      },
      tell: (...event) => tell(...event),
    }),
  });
}
