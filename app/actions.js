// What the buttons do.
import { html, popover, sheet } from './dom.js';
import * as habbo from './habbo.js';
import { HOTELS, hotelOf } from './hotels.js';
import * as openclient from './openclient.js';
import { shell } from './shell.js';
import { versionOptions } from './versions.js';
import { chosen, kept, labelOf, newAccount, S, save, shown, tabOf } from './state.js';

const FACTS_LAST = 10 * 60_000;
const PURSE_LASTS = 60 * 60_000;
const SETTLE = 350;
const TABS = 44;
const ADDRESS = 60;
let draw = () => {};
export const onChange = (action) => (draw = action);
const changed = () => {
  save();
  draw();
};
export const say = (note) => {
  S.note = note;
  changed();
};
export const reason = (error) =>
  String(error?.message ?? error).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

export function quiet() {
  for (const { id, kind } of S.tabs) if (kind === 'play') shell.mute(id, kept.settings.mute && id !== S.view);
}
// Shows a tab, or the launcher itself when the view is not one.
function front(view) {
  Object.assign(S, { view, note: '' });
  shell.show(S.tabs.some((tab) => tab.id === view) ? view : null);
  quiet();
}
export function go(view) {
  front(view);
  draw();
}

let settling = null;
export function pick(avatar) {
  S.avatar = avatar;
  S.note = '';
  if (avatar) S.account.chosen = avatar.id;
  clearTimeout(settling);
  settling = setTimeout(() => details(S.account, avatar), SETTLE);
  changed();
}
export function enter(account) {
  Object.assign(S, { account, search: '' });
  kept.current = account?.id ?? null;
  front('home');
  pick(account ? chosen(account) : null);
}

function signedOut(account) {
  account.signedIn = false;
  changed();
}

// Facts and purse, kept with the account. Habbo gives the purse only for the avatar the website is on.
async function details(account, avatar) {
  if (!avatar || !account.signedIn) return;
  const old = (record, most) => Date.now() - (record?.at ?? 0) > most;
  const { id } = avatar;
  try {
    if (old(account.facts[id], FACTS_LAST))
      account.facts[id] = {
        ...account.facts[id],
        ...(await habbo.factsOf(account, avatar).catch(closed)),
        at: Date.now(),
      };
    draw();
    if (id === account.used && old(account.purses[id], PURSE_LASTS))
      account.purses[id] = { ...(await habbo.purse(account)), at: Date.now() };
    changed();
  } catch (error) {
    if (error instanceof habbo.SignedOut) signedOut(account);
  }
}
// A profile can be closed to others; what was known of it stays.
const closed = (error) => {
  if (error instanceof habbo.Missing) return null;
  throw error;
};

// Asks Habbo for the account again, and gives what went wrong, if anything. An answer that comes after a play or a
// sign-out is about how it was before, and is left out.
const asking = new Map();
const moves = new WeakMap();
const moved = (account) => moves.set(account, (moves.get(account) ?? 0) + 1);
export function refresh(account) {
  if (!asking.has(account))
    asking.set(
      account,
      ask(account).finally(() => asking.delete(account)),
    );
  return asking.get(account);
}
async function ask(account) {
  const before = moves.get(account);
  try {
    const { used, facts, avatars } = await habbo.session(account);
    if (moves.get(account) !== before) return '';
    const arrived = !account.signedIn;
    Object.assign(account, { signedIn: true, used, avatars });
    account.facts[used] = { ...facts, at: Date.now() };
    if (arrived) account.chosen = used;
    if (S.account === account) S.avatar = chosen(account);
    changed();
    if (S.account === account) details(account, S.avatar);
    return '';
  } catch (error) {
    if (error instanceof habbo.SignedOut && moves.get(account) === before) signedOut(account);
    return reason(error);
  }
}

export async function renew(account) {
  const problem = await refresh(account);
  if (problem) say(problem);
}

function openTab(tab) {
  S.tabs = [...S.tabs.filter((each) => each.id !== tab.id), tab];
}
export function closeTab(tab) {
  S.tabs = S.tabs.filter((each) => each !== tab);
  shell.close(tab.id);
  keepPlaying();
  if (tab.kind === 'site' && tab.account.signedIn) refresh(tab.account);
  if (S.view === tab.id) enter(tab.account);
  else draw();
}
const keepPlaying = () => {
  kept.playing = S.tabs
    .filter((tab) => tab.kind === 'play')
    .map((tab) => ({ account: tab.account.id, avatar: tab.avatar.id }));
  save();
};

export async function site(account, address) {
  const id = `site-${account.id}`;
  if (!tabOf(account, 'site')) {
    const first = address ?? `${hotelOf(account).site}/`;
    openTab({ id, kind: 'site', account, address: first });
    await shell.open({ id, profile: account.id, address: first, top: TABS + ADDRESS });
  } else if (address) await shell.go(id, address);
  go(id);
}
function add(hotel) {
  const account = newAccount(hotel);
  kept.accounts.push(account);
  Object.assign(S, { account, avatar: null, search: '' });
  save();
  return site(account);
}

export const chooseHotel = (button) =>
  popover(
    button,
    HOTELS.map((hotel) => [hotel.name, () => add(hotel.id)]),
  );

// One avatar of an account can be in the hotel, so another one of it takes over its tab.
export async function play(account, avatar, { show = true } = {}) {
  if (S.busy || !avatar || avatar.banned) return;
  S.busy = account.id;
  say('');
  try {
    await habbo.use(account, avatar);
    moved(account);
    account.used = avatar.id;
    const ticket = await habbo.ticket(account);
    const id = `play-${account.id}`;
    account.chosen = avatar.id;
    openTab({ id, kind: 'play', account, avatar });
    await openclient.start(id, account, ticket, TABS);
    keepPlaying();
    S.busy = '';
    details(account, avatar);
    if (!tabOf(account)) return;
    if (show) go(id);
    else shell.mute(id, kept.settings.mute);
  } catch (error) {
    S.busy = '';
    if (error instanceof habbo.SignedOut) account.signedIn = false;
    if (show && S.view === tabOf(account)?.id) enter(account);
    say(reason(error));
  }
  draw();
}

// Opens the clients again that ran when the launcher closed, unless somebody was faster.
export async function reopen(playing) {
  for (const { account: id, avatar } of playing) {
    while (S.busy) await new Promise((done) => setTimeout(done, 250));
    const account = shown().find((each) => each.id === id && each.signedIn);
    const found = account?.avatars.find((each) => each.id === avatar);
    if (found && !tabOf(account)) await play(account, found, { show: false });
  }
}

export function primary() {
  const { account, avatar } = S;
  if (!account) return ['Add account', null];
  if (S.busy) return ['Starting', null];
  if (!account.signedIn) return ['Log in', () => site(account)];
  if (!avatar) return ['Refresh', () => renew(account)];
  if (avatar.banned) return ['Banned', null];
  const tab = tabOf(account);
  if (tab?.avatar.id === avatar.id) return ['Go to tab', () => go(tab.id)];
  return [tab ? 'Switch' : 'Play', () => play(account, avatar)];
}

export async function signOut(account) {
  moved(account);
  account.signedIn = false;
  for (const tab of S.tabs.filter((each) => each.account === account)) closeTab(tab);
  await shell.clear(account.id, ['cookies', 'localstorage', 'indexdb']);
  Object.assign(account, { signedIn: false, avatars: [], facts: {}, purses: {}, used: null, chosen: null });
  enter(account);
}
export async function remove(account) {
  const answer = await sheet(
    html`<h2>${labelOf(account)}</h2>
      <div><button class="solid" value="delete">Delete</button><button class="link" value="">Cancel</button></div>`,
  );
  if (!answer) return;
  kept.accounts = kept.accounts.filter((each) => each !== account);
  await shell.clear(account.id);
  changed();
}
export async function adjust(account) {
  const answer = await sheet(
    html`<h2>${labelOf(account)}</h2>
      <label
        >Name<input
          class="field"
          name="label"
          value="${account.label}"
          placeholder="${labelOf(account)}"
          maxlength="40"
      /></label>
      <label
        >Version<select class="field" name="version">
          ${versionOptions(account.version)}
        </select></label
      >
      <div><button class="solid" value="done">Done</button><button class="link" value="archive">Archive</button></div>`,
  );
  if (!answer) return;
  Object.assign(account, { label: answer.label.trim(), version: answer.version });
  if (answer.pressed === 'archive') {
    for (const tab of S.tabs.filter((each) => each.account === account)) closeTab(tab);
    account.archived = true;
    enter(shown()[0] ?? null);
  }
  changed();
}

export async function askLine(name, placeholder) {
  const answer = await sheet(
    html`<h2>${name}</h2>
      <input class="field" name="line" placeholder="${placeholder}" aria-label="${name}" />
      <div><button class="solid" value="done">Done</button><button class="link" value="">Cancel</button></div>`,
  );
  return answer?.line.trim();
}
