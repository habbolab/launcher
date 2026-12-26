// Runs openclient in a tab. Every client shares one profile, so extensions and settings are the same for all.
import { HOTELS, hotelOf } from './hotels.js';
import { shell } from './shell.js';
import { kept } from './state.js';

const PROFILE = 'openclient';
const MANAGER = 'manager';
const PORT = 30001;
const STARTS = 45_000;

const gameHost = (server) =>
  (kept.settings.host || `game-{hotel}.habbo.com:${PORT}`).replace('{hotel}', server.slice(2));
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
async function ready() {
  await shell.open({ id: MANAGER, profile: PROFILE, address: kept.settings.openclient, seed: {} });
  const until = Date.now() + STARTS;
  while (!(await shell.evaluate(MANAGER, 'Boolean(globalThis.oc?.extensions)').catch(() => false))) {
    if (Date.now() > until) throw new Error('openclient did not start');
    await new Promise((done) => setTimeout(done, 250));
  }
}

// Asks openclient itself, in a tab nobody sees, that goes away a minute after the last question.
export async function ask(code) {
  clearTimeout(closing);
  manager ??= ready().catch((error) => {
    manager = null;
    throw error;
  });
  await manager;
  try {
    return await shell.evaluate(MANAGER, `(async () => { ${code} })()`);
  } finally {
    closing = setTimeout(() => {
      manager = null;
      shell.close(MANAGER);
    }, 60_000);
  }
}

const SHOWN = [
  'id',
  'name',
  'description',
  'version',
  'author',
  'icon',
  'builtIn',
  'core',
  'enabled',
  'store',
  'needs',
  'reviewed',
];
const slim = `const slim = (list) => list.map((item) => Object.fromEntries(${JSON.stringify(SHOWN)}.map((key) => [key, item[key]])));`;
const call = (name, ...args) => `await oc.extensions.${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')});`;

export const extensions = {
  installed: () => ask(`${slim} return slim(await oc.extensions.list());`),
  store: () => ask(`${slim} return slim(await oc.extensions.store());`),
  install: (id) =>
    ask(
      `const item = (await oc.extensions.store()).find((each) => each.id === ${JSON.stringify(id)}); await oc.extensions.install(item.source, { commit: item.commit, id: item.id, store: true });`,
    ),
  add: (address) => ask(call('install', address)),
  addFiles: (files) =>
    ask(
      `const files = ${JSON.stringify(files)}.map(({ name, data }) => new File([Uint8Array.from(atob(data), (each) => each.charCodeAt(0))], name)); await oc.extensions.install(files);`,
    ),
  remove: (id) => ask(call('remove', id)),
  enable: (id, on) => ask(call('enable', id, on)),
  update: () =>
    ask(
      `const listed = await oc.extensions.store(); let count = 0; for (const item of await oc.extensions.list()) { if (item.builtIn) continue; const fresh = await oc.extensions.update(item, listed).catch(() => null); if (!fresh) continue; await oc.extensions.install(fresh.source, { id: item.id, commit: fresh.commit, store: item.store }); count++; } return count;`,
    ),
};

const FORGET = `const forget = (name) => new Promise((done) => { const request = indexedDB.deleteDatabase(name); request.onsuccess = request.onerror = request.onblocked = () => done(); });`;
export const clearCache = () =>
  ask(
    `${FORGET} await forget('openclient-assets'); for (const name of await caches.keys()) await caches.delete(name);`,
  );
export const clearStorage = () => ask(`${FORGET} localStorage.clear(); await forget('openclient');`);
