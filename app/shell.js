const listeners = new Map();
export const listen = (name, action) => listeners.set(name, action);
window.shell.on((name, detail) => listeners.get(name)?.(detail));

// What anybody can ask a website, without a login.
export async function ask(address) {
  const { status, text } = await shell.request(null, { address, headers: { 'user-agent': navigator.userAgent } });
  if (status !== 200) throw new Error(`${new URL(address).hostname} answered ${status}`);
  return text;
}

export const shell = new Proxy(
  {},
  {
    get:
      (_, name) =>
      (...args) =>
        window.shell.call(name, ...args),
  },
);
