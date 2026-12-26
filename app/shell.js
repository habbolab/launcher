const listeners = new Map();
export const listen = (name, action) => listeners.set(name, action);
window.shell.on((name, detail) => listeners.get(name)?.(detail));

export const shell = new Proxy(
  {},
  {
    get:
      (_, name) =>
      (...args) =>
        window.shell.call(name, ...args),
  },
);
