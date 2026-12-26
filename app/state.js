import { HOTELS } from './hotels.js';
import { shell } from './shell.js';

export const DEFAULTS = {
  openclient: 'https://habbolab.github.io/openclient/',
  gamedata: '',
  host: '',
  version: '',
  reopen: true,
  mute: true,
};
// What an empty setting stands for.
export const USUAL = {
  gamedata: 'https://habbolab.github.io/gamedata/{hotel}',
  host: 'game-{hotel}.habbo.com:30001',
};
const SAVE_AFTER = 300;

// What is kept between starts. `S` below is only for the screen.
export const kept = { accounts: [], settings: { ...DEFAULTS }, playing: [], current: null };
export const S = {
  platform: 'macos',
  view: 'home',
  account: null,
  avatar: null,
  search: '',
  wide: false,
  note: '',
  busy: '',
  part: 'news',
  hotel: 'com',
  shelf: 'Installed',
  tabs: [],
};

let timer = null;
export function save() {
  clearTimeout(timer);
  timer = setTimeout(() => shell.save(kept), SAVE_AFTER);
}

export async function restore() {
  const found = await shell.load();
  if (!found) return;
  kept.accounts = (found.accounts ?? [])
    .filter((account) => account?.id && HOTELS.some((hotel) => hotel.id === account.hotel))
    .map((account) => ({ ...newAccount(account.hotel), ...account }));
  kept.settings = { ...DEFAULTS, ...found.settings };
  kept.playing = found.playing ?? [];
  kept.current = found.current ?? null;
}

export const newAccount = (hotel) => ({
  id: `a${crypto.randomUUID()}`,
  hotel,
  label: '',
  version: '',
  signedIn: false,
  archived: false,
  used: null,
  chosen: null,
  stars: [],
  avatars: [],
  facts: {},
  purses: {},
});

export const shown = () => kept.accounts.filter((account) => !account.archived);
export const labelOf = (account) =>
  account.label || account.avatars.find((avatar) => avatar.id === account.used)?.name || 'New';
const byUse = (account) => (a, b) =>
  account.stars.includes(b.id) - account.stars.includes(a.id) ||
  a.banned - b.banned ||
  (Date.parse(b.last) || 0) - (Date.parse(a.last) || 0) ||
  a.name.localeCompare(b.name);
export const roster = (account, search = '') =>
  account.avatars.filter((avatar) => avatar.name.toLowerCase().includes(search.toLowerCase())).sort(byUse(account));
export const chosen = (account) =>
  account.avatars.find((avatar) => avatar.id === account.chosen) ?? roster(account)[0] ?? null;
export const tabOf = (account, kind = 'play') => S.tabs.find((tab) => tab.kind === kind && tab.account === account);
