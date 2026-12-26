// Runs openclient in a tab. Every client shares one profile, so extensions and settings are the same for all.
import { HOTELS, hotelOf } from './hotels.js';
import { shell } from './shell.js';
import { kept, USUAL } from './state.js';

const PROFILE = 'openclient';
const MANAGER = 'manager';
const STARTS = 45_000;
const STAYS = 60_000;

const gameHost = (server) => (kept.settings.host || USUAL.host).replace('{hotel}', server.slice(2));
export const versionOf = (account) =>
  account.version || kept.settings.version || (hotelOf(account).beta ? 'beta' : 'auto');

// Habbo's servers and files answer to Habbo's own pages, so requests to a hotel come from its site.
export const originRules = () => [
  ...HOTELS.flatMap(({ id, site }) => [
    {
      match: `wss://game-${{ com: 'us', 'com.br': 'br', 'com.tr': 'tr', sandbox: 's*' }[id] ?? id}.habbo.com*`,
      send: { Origin: site },
    },
    { match: `${site}/*`, send: { Origin: site }, get: { 'access-control-allow-origin': '*' } },
  ]),
  { match: 'https://images.habbo.com/*', get: { 'access-control-allow-origin': '*' } },
];

export const prepare = () => shell.rules(PROFILE, originRules());

export function seedFor(account, { server, ticket }) {
  const hotel = hotelOf(account);
  const { gamedata, host } = kept.settings;
  const version = versionOf(account);
  // The copy of the gamedata has no beta hotel, so that one gives its own.
  const files = gamedata.replace('{hotel}', hotel.id.split('.').at(-1)) || (hotel.beta ? hotel.site : '');
  const session = {
    server,
    ticket,
    websocketUrl: `wss://${gameHost(server)}/websocket`,
    websiteUrl: hotel.site,
    ...(files ? { gamedataUrl: files } : {}),
  };
  return {
    globals: { openclientLaunch: { session, hotel: hotel.id, version } },
    // An openclient without openclientLaunch goes in by what its own start page keeps.
    local: {
      'openclient.start': JSON.stringify({
        hotel: hotel.id,
        version,
        ...(gamedata ? { source: gamedata } : {}),
        ...(host ? { host } : {}),
      }),
    },
    session: { 'openclient.start.trying': JSON.stringify({ ticket, hotels: [hotel.id], next: true }) },
  };
}

export const start = (id, account, ticket, top) =>
  shell.open({ id, profile: PROFILE, address: kept.settings.openclient, top, seed: seedFor(account, ticket) });

let manager = null;
let closing = null;
let asked = 0;
export function leave() {
  clearTimeout(closing);
  manager = null;
  return shell.close(MANAGER);
}
async function ready() {
  await shell.open({ id: MANAGER, profile: PROFILE, address: kept.settings.openclient, seed: {} });
  const until = Date.now() + STARTS;
  while (!(await shell.evaluate(MANAGER, 'Boolean(globalThis.oc?.extensions)').catch(() => false))) {
    if (Date.now() > until) throw new Error('openclient did not start');
    await new Promise((done) => setTimeout(done, 250));
  }
}

// Runs a function inside openclient, in a tab nobody sees that goes away a while after the last question. The function
// is sent as text, so it only knows the page and what it is given.
async function ask(action, ...args) {
  clearTimeout(closing);
  asked++;
  try {
    manager ??= ready();
    await manager;
    return await shell.evaluate(MANAGER, `(${action})(...${JSON.stringify(args)})`);
  } catch (error) {
    if (asked === 1) await leave();
    throw error;
  } finally {
    if (--asked === 0 && manager) closing = setTimeout(leave, STAYS);
  }
}

const SHOWN = ['id', 'name', 'description', 'version', 'icon', 'builtIn', 'core', 'enabled', 'needs'];
const list = (from) =>
  ask(
    async (from, shown) => {
      const items = await oc.extensions[from]();
      return items.map((item) => Object.fromEntries(shown.map((key) => [key, item[key]])));
    },
    from,
    SHOWN,
  );
const call = (name, ...args) => ask(async (name, args) => void (await oc.extensions[name](...args)), name, args);

export const extensions = {
  installed: () => list('list'),
  store: () => list('store'),
  add: (address) => call('install', address),
  remove: (id) => call('remove', id),
  enable: (id, on) => call('enable', id, on),
  install: (id) =>
    ask(async (id) => {
      const { source, commit } = (await oc.extensions.store()).find((item) => item.id === id);
      await oc.extensions.install(source, { id, commit, store: true });
    }, id),
  addFiles: (files) =>
    ask(async (files) => {
      const bytes = (data) => Uint8Array.from(atob(data), (each) => each.charCodeAt(0));
      await oc.extensions.install(files.map(({ name, data }) => new File([bytes(data)], name)));
    }, files),
  update: () =>
    ask(async () => {
      const store = await oc.extensions.store();
      for (const item of await oc.extensions.list()) {
        const fresh = !item.builtIn && (await oc.extensions.update(item, store).catch(() => null));
        if (fresh) await oc.extensions.install(fresh.source, { id: item.id, commit: fresh.commit, store: item.store });
      }
    }),
};

const forget = (name) =>
  ask(
    (name) =>
      new Promise((done) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = request.onerror = request.onblocked = () => done();
      }),
    name,
  );
export async function clearCache() {
  await forget('openclient-assets');
  await ask(async () => {
    for (const name of await caches.keys()) await caches.delete(name);
  });
}
export async function clearStorage() {
  await ask(() => localStorage.clear());
  await forget('openclient');
  await leave();
}
