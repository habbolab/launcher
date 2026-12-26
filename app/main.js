import * as act from './actions.js';
import { box, CUBE, el, html, on, pixels, popover } from './dom.js';
import { picture } from './habbo.js';
import { home } from './home.js';
import { hotelOf } from './hotels.js';
import { PAGES } from './pages.js';
import { listen, shell } from './shell.js';
import { chosen, kept, labelOf, restore, roster, S, shown, tabOf } from './state.js';
import { loadVersions } from './versions.js';

const MENU = [
  ['home', 'Habbos'],
  ['community', 'Community'],
  ['extensions', 'Extensions'],
  ['settings', 'Settings'],
];
const PAGES_APART = 1000;
const byId = (id) => kept.accounts.find((account) => account.id === id);

function header() {
  const logins = el(
    html`<div class="logins" role="group" aria-label="Accounts" data-keep="logins">
      ${shown().map((account) => html`<button data-login="${account.id}" aria-pressed="${account === S.account}"><b>${labelOf(account)}</b><small>${account.hotel}</small>${tabOf(account) && html`<i aria-label="Playing"></i>`}${account === S.account && pixels('down', 1.5)}</button>`)}
      <button class="plus" aria-label="Add account">${pixels('plus', 1.75)}</button>
    </div>`,
  );
  on(logins, '[data-login]', (button) => {
    const account = byId(button.dataset.login);
    if (account !== S.account || S.view !== 'home') return act.enter(account);
    popover(button, [
      ['Website', () => act.site(account)],
      ['Adjust', () => act.adjust(account)],
      ...(account.signedIn
        ? [
            ['Refresh', () => act.renew(account)],
            ['Sign out', () => act.signOut(account)],
          ]
        : []),
    ]);
  });
  on(logins, '.plus', act.chooseHotel);
  const menu = el(
    html`<nav class="menu" aria-label="Launcher">
      ${MENU.map(([key, label]) => html`<button data-go="${key}" ${S.view === key && html`aria-current="page"`}>${label}</button>`)}
    </nav>`,
  );
  on(menu, '[data-go]', (button) => act.go(button.dataset.go));
  return box('top', logins, menu);
}

function address(tab) {
  const node = el(
    html`<header class="address">
      <button aria-label="Back">${pixels('left', 2)}</button><button aria-label="Forward">${pixels('right', 2)}</button
      ><button aria-label="Reload">${pixels('again', 2)}</button
      ><input
        class="field"
        data-focus="address"
        value="${tab.address}"
        aria-label="Address"
        spellcheck="false"
      />${tab.failed && html`<p class="note" role="alert">${tab.failed}</p>`}
    </header>`,
  );
  const [back, forward, again] = node.querySelectorAll('button');
  back.onclick = () => shell.go(tab.id, 'back');
  forward.onclick = () => shell.go(tab.id, 'forward');
  again.onclick = () => shell.go(tab.id, 'reload');
  node.querySelector('input').onkeydown = ({ key, target }) => {
    if (key !== 'Enter') return;
    target.blur();
    shell.go(tab.id, /^https?:\/\//.test(target.value) ? target.value : `https://${target.value}`);
  };
  return node;
}

// A Mac draws these itself.
function frame() {
  const node = el(
    html`<div class="frame">
      ${['minimize', 'maximize', 'close'].map((name) => html`<button data-window="${name}" aria-label="${name}">${pixels(name === 'close' ? 'leave' : name, 1)}</button>`)}
    </div>`,
  );
  on(node, '[data-window]', ({ dataset }) => shell.window(dataset.window));
  return node;
}

function tabs() {
  const start = el(
    html`<button
      class="tab start"
      ${!S.tabs.some((tab) => tab.id === S.view) && html`aria-current="page"`}
      aria-label="Launcher"
    >
      ${CUBE}
    </button>`,
  );
  start.onclick = () => act.enter(S.account);
  const each = S.tabs.map((tab) => {
    const name = tab.kind === 'play' ? tab.avatar.name : hotelOf(tab.account).name;
    const node = el(
      html`<div
        class="tab"
        data-colour="${hotelOf(tab.account).colour}"
        ${S.view === tab.id && html`aria-current="page"`}
      >
        <button>
          ${tab.kind === 'play' && html`<i class="head"><img src="${picture(tab.avatar.figure)}" alt="" /></i>`}<span
            >${name}</span
          ></button
        ><button class="shut" aria-label="Close ${name}">${pixels('close', 1)}</button>
      </div>`,
    );
    node.firstElementChild.onclick = () => act.go(tab.id);
    node.lastElementChild.onclick = () => act.closeTab(tab);
    node.onauxclick = (event) => event.button === 1 && act.closeTab(tab);
    return node;
  });
  document.querySelector('.tabs').replaceChildren(start, ...each, ...(S.platform === 'macos' ? [] : [frame()]));
}

let moved = null;
function draw() {
  const main = document.querySelector('main');
  const at = new Map(
    [...document.querySelectorAll('[data-keep]')].map((node) => [node.dataset.keep, [node.scrollLeft, node.scrollTop]]),
  );
  const { focus } = document.activeElement?.dataset ?? {};
  const caret = focus && document.activeElement.selectionStart;
  // What is being typed stays, but the address of the page is never hidden by what was typed before.
  const typed =
    focus === 'address' && document.hasFocus() && document.activeElement.value !== document.activeElement.defaultValue
      ? document.activeElement.value
      : null;
  const tab = S.tabs.find((each) => each.id === S.view);
  document.documentElement.dataset.colour = hotelOf(tab?.account ?? S.account ?? { hotel: 'com' }).colour;
  tabs();
  main.className = tab?.kind ?? S.view;
  if (tab) main.replaceChildren(...(tab.kind === 'site' ? [address(tab)] : []));
  else if (S.view === 'home') main.replaceChildren(header(), ...home(main.clientWidth, main.clientHeight, draw));
  else main.replaceChildren(header(), PAGES[S.view](draw));
  const name = main.querySelector('h1[data-room]');
  if (name) name.style.fontSize = `${Math.min(112, Math.floor((112 * name.dataset.room) / name.offsetWidth))}px`;
  for (const node of main.querySelectorAll('[data-keep]'))
    [node.scrollLeft, node.scrollTop] = at.get(node.dataset.keep) ?? [0, 0];
  if (moved !== S.avatar)
    for (const node of main.querySelectorAll('[data-keep] > [aria-pressed=true]'))
      node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  moved = S.avatar;
  const next = focus && main.querySelector(`[data-focus=${focus}]`);
  if (next) {
    if (typed !== null) next.value = typed;
    next.focus();
    next.setSelectionRange(caret, caret);
  }
}

addEventListener('keydown', (event) => {
  if (
    S.view !== 'home' ||
    !S.account ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    document.querySelector('dialog, [popover]')
  )
    return;
  const seeking = event.target.dataset?.focus === 'seek';
  if (event.key === 'Escape') {
    Object.assign(S, { search: '', wide: false });
    document.activeElement.blur();
    return draw();
  }
  if (event.key === 'Enter' && (seeking || event.target === document.body)) return void act.primary()[1]?.();
  const wide = document.querySelector('.strip.wide');
  const row = wide ? getComputedStyle(wide).gridTemplateColumns.split(' ').length : 0;
  const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: row, ArrowUp: -row }[event.key];
  if (move === undefined) {
    if (!seeking && event.key.length === 1 && event.key !== ' ') document.querySelector('[data-focus=seek]')?.focus();
    return;
  }
  event.preventDefault();
  if (!move) {
    const list = shown();
    return act.enter(
      list[(list.indexOf(S.account) + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length],
    );
  }
  const list = roster(S.account, S.search);
  const from = list.findIndex((avatar) => avatar.id === S.avatar?.id);
  if (list.length) act.pick(list[Math.max(0, Math.min(list.length - 1, from + move))]);
});
addEventListener('resize', () => draw());

const tabById = (id) => S.tabs.find((tab) => tab.id === id);
listen('tab', ({ id, ...now }) => {
  const tab = tabById(id);
  if (!tab) return;
  if (tab.kind === 'play') return void (now.failed && ended(id, now.failed));
  Object.assign(tab, { failed: '' }, now);
  if (S.view === id) draw();
});
listen('cookies', async ({ id }) => {
  const tab = tabById(id);
  if (!tab || tab.account.signedIn || (await act.refresh(tab.account)) || !tab.account.signedIn) return;
  act.closeTab(tab);
});
// The website's own way into the hotel is a link for Habbo's program.
listen('link', async ({ id, address: to }) => {
  const account = tabById(id)?.account;
  if (!to.startsWith('habbo:') || !account?.signedIn) return;
  await act.refresh(account);
  act.play(
    account,
    account.avatars.find((avatar) => avatar.id === account.used),
  );
});
// A client can ask for a page without a click, so only the one in front may, and not all the time.
let opened = 0;
listen('external', ({ id, address: to }) => {
  if (S.view !== id || Date.now() - opened < PAGES_APART) return;
  opened = Date.now();
  shell.external(to);
});
// A client that loads again has lost its connection: the ticket it had is used.
const ended = (id, note) => {
  const tab = tabById(id);
  if (tab?.kind !== 'play') return;
  const here = S.view === id || (S.view === 'home' && S.account === tab.account);
  act.closeTab(tab);
  if (here) act.say(note);
};
listen('lost', ({ id }) => ended(id, 'Disconnected'));
listen('client', ({ id, name, detail }) => name === 'out' && ended(id, detail || 'Disconnected'));
function reload(tab) {
  if (!tab) return S.account && act.renew(S.account);
  return tab.kind === 'play' ? act.play(tab.account, tab.avatar) : shell.go(tab.id, 'reload');
}
listen('command', (command) => {
  const tab = tabById(S.view);
  if (command === 'launcher') act.enter(S.account);
  else if (command === 'close') tab ? act.closeTab(tab) : S.tabs.length || window.close();
  else if (command === 'reload') reload(tab);
  else {
    const wanted = S.tabs[command.replace('tab ', '') - 1];
    if (wanted) act.go(wanted.id);
  }
});

act.onChange(draw);
await restore();
S.account = byId(kept.current) ?? shown()[0] ?? null;
S.avatar = S.account && chosen(S.account);
draw();
// Only now the shell counts this version as one that works.
S.platform = (await shell.ready()).platform;
document.documentElement.dataset.platform = S.platform;
draw();
document.fonts.ready.then(draw);
loadVersions().then(draw, () => {});
const before = kept.settings.reopen ? [...kept.playing] : [];
for (const account of shown()) if (account.signedIn) await act.refresh(account);
await act.reopen(before);
