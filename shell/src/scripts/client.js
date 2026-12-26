{
  const { origin, globals } = SEED;
  const { invoke } = window.__TAURI_INTERNALS__;
  const report = (name, detail) => invoke('report', { name, detail: String(detail ?? '') }).catch(() => {});
  if (location.origin === origin)
    for (const [name, value] of Object.entries(globals ?? {})) window[name] = Object.freeze({ ...value, report });
}
