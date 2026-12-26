// Runs inside the shell in place of app/, tries everything it can do, and sends what came of it to the test.
const call = (name, ...args) => window.shell.call(name, ...args);
const events = [];
window.shell.on((name, detail) => events.push([name, detail]));
const { platform, api } = await call('ready');
const { site } = await call('load');
const wait = async (check, what) => {
  for (let tries = 0; tries < 150; tries++) {
    const found = await check();
    if (found) return found;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`${what} did not happen; ${JSON.stringify(events.slice(-6))}`);
};
const event = (name, matches) =>
  wait(() => events.find(([each, detail]) => each === name && matches(detail)), `${name} ${matches}`);
const refused = (promise) =>
  promise.then(
    () => false,
    (error) => String(error),
  );
const who = async (profile) => (await call('request', profile, { address: `${site}/who` })).text;
const results = {};
const step = async (name, action) => {
  call('request', null, { address: `${site}/step?${name}` });
  try {
    results[name] = await action();
  } catch (error) {
    results[name] = `failed: ${error?.message ?? error}`;
  }
};

await step('platform', () => `${platform} ${typeof api}`);
await step('kept', () => who('a'));
await step('clear', async () => {
  await call('clear', 'a');
  await call('clear', 'b');
  await call('clear', 'client');
  return [await who('a'), await who('b')];
});
await step('plain', async () => (await call('request', null, { address: `${site}/who` })).text);
await step('login', async () => {
  await call('request', 'a', { address: `${site}/login?A` });
  await call('request', 'b', { address: `${site}/login?B` });
  return [await who('a'), await who('b')];
});
await step('post', async () => {
  const options = { method: 'POST', body: '{"a":1}', headers: { 'content-type': 'application/json' } };
  return JSON.parse(
    (await call('request', 'a', { address: `${site}/echo`, referrer: `${site}/from`, ...options })).text,
  );
});
await step('status', async () => (await call('request', 'a', { address: `${site}/missing` })).status);
await step('unreachable', () => refused(call('request', 'a', { address: 'http://127.0.0.1:1/' })));

await step('tab', async () => {
  await call('open', { id: 'tab', profile: 'a', address: `${site}/page`, top: 104 });
  await call('show', 'tab');
  await event('tab', ({ id, address }) => id === 'tab' && address === `${site}/page`);
  const before = events.length;
  await call('go', 'tab', `${site}/login?C`);
  await wait(() => events.slice(before).some(([name]) => name === 'cookies'), 'cookies');
  return who('a');
});
await step('not a client', () => refused(call('evaluate', 'tab', '1')));
await step('link', async () => {
  await call('go', 'tab', `${site}/link`);
  return (await event('link', ({ id }) => id === 'tab'))[1].address;
});

const launch = (id, globals) =>
  call('open', { id, profile: 'client', address: `${site}/client`, top: 44, seed: { globals } });
const inside = (id, code) => wait(() => call('evaluate', id, code).catch(() => null), `an answer of ${id}`);
await step('client', async () => {
  await launch('client', { given: { ticket: 't' } });
  await call('show', 'client');
  await event('client', ({ id, name }) => id === 'client' && name === 'in');
  return inside(
    'client',
    'Promise.resolve({ ticket: given.ticket, stored: localStorage.length + sessionStorage.length })',
  );
});
await step('error', () => refused(call('evaluate', 'client', 'Promise.reject(new Error("oops"))')));
await step('page can not call', () =>
  inside(
    'client',
    `window.__TAURI_INTERNALS__.invoke('call', { name: 'load', args: [] }).then(() => 'open', () => 'closed')`,
  ),
);
await step('external', async () => {
  await call('evaluate', 'client', `void window.open('https://example.test/')`);
  return (await event('external', ({ id }) => id === 'client'))[1].address;
});
await step('mute', async () => [await call('mute', 'client', true), await call('mute', 'client', false)]);
await step('hidden', async () => {
  await call('show', null);
  const count = `new Promise((done) => { const start = Date.now(); let n = 0; const next = () => (++n < 20 ? setTimeout(next, 50) : done(Date.now() - start)); next(); })`;
  return (await call('evaluate', 'client', count)) < 5000;
});
await step('two clients', async () => {
  await launch('second', { given: { ticket: 'u' } });
  return [await inside('second', 'given.ticket'), await inside('client', 'given.ticket')];
});
await step('loads again', async () => {
  await call('go', 'client', 'reload');
  return (await event('lost', ({ id }) => id === 'client'))[0];
});
await step('close', async () => {
  for (const id of ['tab', 'client', 'second']) await call('close', id);
  return refused(call('evaluate', 'second', '1'));
});
await step('refuses', async () => [
  await refused(call('open', { id: 'x', profile: '../x', address: site })),
  await refused(call('open', { id: 'x', profile: 'x', address: 'file:///etc/passwd' })),
  await refused(call('external', 'file:///etc/passwd')),
  await refused(call('nothing')),
]);
await call('request', null, { method: 'POST', address: `${site}/done`, body: JSON.stringify(results) });
