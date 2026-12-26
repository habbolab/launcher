// The app in a browser without a window, with a made-up shell and a made-up Habbo behind it.
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { webkit } from 'playwright-core';

const APP = join(import.meta.dirname, '..', 'app');
const HOME = 'https://app.test/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const LOOKS = [
  'hr-831-45.hd-180-2.ch-215-92.lg-280-82.sh-300-64.ha-1003-85',
  'hr-515-33.hd-600-1.ch-635-70.lg-716-66.sh-735-68',
  'hr-115-42.hd-195-19.ch-255-66.lg-275-110.sh-305-62.ea-1401-62',
  'hr-890-45.hd-629-8.ch-665-76.lg-696-81.sh-730-62.ha-1012-110',
];

export const avatars = (names) =>
  names.map((name, index) => ({
    uniqueId: `hhnl-${name}`,
    name,
    figureString: LOOKS[index % LOOKS.length],
    motto: `${name} & co <b>`,
    habboClubMember: index === 0,
    buildersClubMember: false,
    banned: false,
    creationTime: '2014-03-12T10:00:00.000+0000',
    lastWebAccess: new Date(Date.now() - index * 86_400_000).toISOString(),
  }));

function makeExtensions() {
  const store = [
    {
      id: 'outfits',
      name: 'Outfits',
      description: 'Save the looks you like',
      version: '1.1.0',
      source: 's',
      commit: 'c',
    },
  ];
  const list = [{ id: 'settings', core: true, builtIn: true, name: 'Settings', version: '1' }];
  const at = (id) => list.findIndex((item) => item.id === id);
  return {
    list: async () => list,
    store: async () => store,
    install: async (_source, { id }) => void list.push({ ...store.find((item) => item.id === id), enabled: true }),
    remove: async (id) => void list.splice(at(id), 1),
    enable: async (id, on) => void (list[at(id)].enabled = on),
    update: async () => null,
  };
}

// What Habbo answers a profile that is logged in, or not.
export class Hotel {
  offline = false;
  asked = [];
  #profiles = new Map();
  #tickets = 0;

  logIn(profile, list) {
    this.#profiles.set(profile, { list, used: 0 });
  }
  signOut(profile) {
    this.#profiles.delete(profile);
  }
  use(profile, name) {
    const login = this.#profiles.get(profile);
    login.used = login.list.findIndex((each) => each.name === name);
  }

  answer(profile, { address, method = 'GET', body }) {
    const { hostname, pathname } = new URL(address);
    if (this.offline) throw `${hostname} can not be reached`;
    this.asked.push(`${method} ${hostname}${pathname}`);
    const json = (value, status = 200) => ({ status, text: JSON.stringify(value) });
    if (pathname.endsWith('/versions.json')) return json({ protocols: ['147', '148', '145'] });
    const login = this.#profiles.get(profile);
    if (!login) return json({}, 401);
    const user = login.list[login.used];
    const answers = {
      '/api/user/profile': () => ({
        user: { ...user, currentLevel: 24, currentLevelCompletePercent: 60 },
        friends: [1, 2, 3],
        rooms: [1],
        badges: [1, 2],
      }),
      '/api/user/avatars': () => login.list,
      '/api/user/avatars/select': () => {
        login.used = login.list.findIndex((each) => each.uniqueId === JSON.parse(body).uniqueId);
        return {};
      },
      '/shopapi/purse': () => ({
        creditBalance: 1204,
        diamondBalance: '86',
        habboClubDays: 31,
        buildersClubDays: 0,
        silverBalance: null,
      }),
      '/api/client/clientnative/url': () => ({
        ticket: `hhnl.1234abcd-1234-1234-1234-${String(++this.#tickets).padStart(12, '0')}.v4.${user.name}`,
      }),
    };
    return answers[pathname] ? json(answers[pathname]()) : json({}, 404);
  }
}

export async function launch(t, { state = null, hotel = new Hotel() } = {}) {
  const browser = await webkit.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  page.setDefaultTimeout(10_000);
  const tabs = new Map();
  const shell = { state, tabs, shown: null, opened: [] };
  const oc = { extensions: makeExtensions() };
  const calls = {
    ready: () => ({ api: 1, shell: '1.0.0', platform: 'linux' }),
    load: () => shell.state,
    save: (value) => void (shell.state = value),
    request: (profile, request) => hotel.answer(profile, request),
    open: (tab) => void tabs.set(tab.id, { ...tab, muted: false }),
    show: (id) => void (shell.shown = id),
    close: (id) => void tabs.delete(id),
    go: (id, to) => void (tabs.get(id).address = to),
    mute: (id, muted) => void (tabs.get(id).muted = muted),
    evaluate: (id, code) => {
      if (!tabs.has(id)) throw `there is no client ${id}`;
      return runInNewContext(code, { oc, URL });
    },
    clear: (profile) => hotel.signOut(profile),
    external: (address) => void shell.opened.push(address),
    window: (action) => void shell.opened.push(action),
  };
  await page.exposeFunction('callShell', async (name, args) => {
    try {
      return { value: await calls[name](...args) };
    } catch (error) {
      return { error: String(error?.message ?? error) };
    }
  });
  await page.addInitScript(() => {
    window.shell = {
      call: async (name, ...args) => {
        const { value, error } = await window.callShell(name, args);
        if (error) throw error;
        return value;
      },
      on: (listener) => (window.tell = listener),
    };
  });
  await page.route('**/*', (route) => {
    const { origin, pathname } = new URL(route.request().url());
    const file = join(APP, pathname);
    if (origin !== new URL(HOME).origin) return route.fulfill({ contentType: 'image/png', body: PIXEL });
    if (!existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: TYPES[extname(file)] ?? 'font/woff2', body: readFileSync(file) });
  });
  const broken = [];
  page.on('pageerror', (error) => broken.push(error));
  t.after(() => {
    if (broken.length) throw broken[0];
  });
  await page.goto(`${HOME}index.html`);
  await page.waitForSelector('.top');
  const tell = (name, detail) => page.evaluate(([name, detail]) => window.tell(name, detail), [name, detail]);
  const find = (kind) => [...tabs.values()].filter(({ id }) => id.startsWith(`${kind}-`));

  async function logIn(name = 'Habbo.nl', list = avatars(['Muts', 'Vlechtje'])) {
    await page.click('.plus');
    await page.click(`.list >> text="${name}"`);
    await page.waitForSelector('.address');
    const [{ id, profile }] = find('site').slice(-1);
    hotel.logIn(profile, list);
    await tell('cookies', { id });
    await page.waitForSelector('.launch:has-text("Play")');
    return profile;
  }
  return { page, hotel, shell, tell, find, logIn };
}
