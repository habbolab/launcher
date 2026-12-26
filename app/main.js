import * as act from './actions.js';
import { box, CUBE, el, html, on, pixels, popover } from './dom.js';
import { picture } from './habbo.js';
import { HOTELS, hotelOf } from './hotels.js';
import { prepare } from './openclient.js';
import { PAGES } from './pages.js';
import { listen, shell } from './shell.js';
import { chosen, kept, labelOf, restore, roster, S, save, shown, tabOf } from './state.js';
import { knownVersions, loadVersions } from './versions.js';

const MENU = [
  ['home', 'Habbos'],
  ['community', 'Community'],
  ['extensions', 'Extensions'],
  ['settings', 'Settings'],
];
const PURSE = [
  ['credits', 'Credits'],
  ['diamonds', 'Diamonds'],
  ['hc', 'HC days'],
  ['bc', 'BC days'],
  ['silver', 'Silver'],
];
const FEW = 8;
const DAY = 86_400_000;
const number = (value) => value.toLocaleString('en');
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
      ['Adjust', () => act.adjust(account, knownVersions())],
      ...(account.signedIn
        ? [
            ['Refresh', () => act.refresh(account)],
            ['Sign out', () => act.signOut(account)],
          ]
        : []),
    ]);
  });
  on(logins, '.plus', chooseHotel);
  const menu = el(
    html`<nav class="menu" aria-label="Launcher">
      ${MENU.map(([key, label]) => html`<button data-go="${key}" ${S.view === key && html`aria-current="page"`}>${label}</button>`)}
    </nav>`,
  );
  on(menu, '[data-go]', (button) => act.go(button.dataset.go));
  return box('top', logins, menu);
}
const chooseHotel = (button) =>
  popover(
    button,
    HOTELS.map((hotel) => [hotel.name, () => act.add(hotel.id)]),
  );

function floor(width, height, feet, k) {
  const [w, h] = [64 * k, 32 * k];
  const tile = (x, y) => `M${x} ${y - h}l${w} ${h}-${w} ${h}-${w}-${h}Z`;
  const across = Math.ceil(width / w / 2) * 2 + 2;
  let dark = '';
  for (let row = -4; row * h + feet - h < height; row += 2)
    for (let col = -across; col <= across; col += 2) if (row || col) dark += tile(width / 2 + col * w, feet + row * h);
  return el(
    html`<svg class="floor" width="${width}" height="${height}" aria-hidden="true">
      <path class="tile-dark" d="${dark}" />
      <path class="tile-on" d="${tile(width / 2, feet)}" />
    </svg>`,
  );
}

// The avatars keep their elements between draws, so their pictures do not load again.
const slots = new Map();
function slot(avatar) {
  const { account } = S;
  const key = `${avatar.id} ${avatar.figure} ${avatar.name}`;
  let node = slots.get(key);
  if (!node) {
    node = el(
      html`<button class="slot">
        <img src="${picture(avatar.figure)}" alt="" loading="lazy" draggable="false" /><b>${avatar.name}</b>
      </button>`,
    );
    slots.set(key, node);
  }
  node.onclick = () => act.pick(avatar);
  node.ondblclick = () => act.primary()[1]?.();
  node.setAttribute('aria-pressed', avatar.id === S.avatar?.id);
  node.classList.toggle('playing', tabOf(account)?.avatar.id === avatar.id);
  node.classList.toggle('banned', avatar.banned);
  node.querySelector('svg')?.remove();
  if (account.stars.includes(avatar.id)) node.append(el(pixels('star', 1.75)));
  return node;
}

function tray(rows, many) {
  const { account } = S;
  const list = roster(account, S.search);
  const seek =
    many &&
    el(
      html`<label class="seek ${S.search && 'on'}"
        >${pixels('find')}<b>${S.search ? list.length : account.avatars.length}</b
        ><input data-focus="seek" aria-label="Search" spellcheck="false" autocomplete="off" value="${S.search}"
      /></label>`,
    );
  if (seek) {
    const input = seek.querySelector('input');
    input.oninput = () => {
      S.search = input.value;
      act.pick(roster(account, S.search)[0] ?? S.avatar);
    };
  }
  const strip = box(`strip ${S.wide ? 'wide' : ''}`, ...list.map(slot));
  strip.dataset.keep = 'strip';
  if (S.wide) strip.style.height = `${rows * 120 - 8}px`;
  else
    strip.addEventListener('wheel', (event) => event.deltaX || (strip.scrollLeft += event.deltaY), { passive: true });
  const all =
    many &&
    el(
      html`<button class="all" aria-label="Show all" aria-pressed="${S.wide}">
        ${pixels(S.wide ? 'down' : 'grid')}
      </button>`,
    );
  if (all)
    all.onclick = () => {
      S.wide = !S.wide;
      draw();
    };
  return box('tray', seek, strip, all);
}

function lastSeen(date) {
  const days = Math.floor((Date.now() - Date.parse(date)) / DAY);
  return days < 1 ? 'Today' : `${number(days)} d ago`;
}
function factsOf(account, avatar) {
  const facts = account.facts[avatar.id] ?? {};
  const rows = [
    ['Friends', facts.friends != null && number(facts.friends)],
    ['Rooms', facts.rooms != null && number(facts.rooms)],
    ['Badges', facts.badges != null && number(facts.badges)],
    [
      'Since',
      Date.parse(avatar.since) &&
        new Date(avatar.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    ],
    ['Last seen', Date.parse(avatar.last) && lastSeen(avatar.last)],
  ].filter(([, value]) => value);
  return el(
    html`<div class="facts">
      ${
        facts.level != null &&
        html`<p>
          <b>Level ${facts.level}</b><span class="bar"><i style="width:${facts.percent ?? 0}%"></i></span>
        </p>`
      }
      <dl>
        ${rows.map(
          ([key, value]) =>
            html`<div>
              <dt>${key}</dt>
              <dd>${value}</dd>
            </div>`,
        )}
      </dl>
    </div>`,
  );
}

let hero = null;
function heroOf(avatar, k, feet) {
  if (hero?.dataset.id !== avatar.id)
    hero = el(
      html`<img class="hero step" data-id="${avatar.id}" src="${picture(avatar.figure)}" alt="" draggable="false" />`,
    );
  hero.classList.toggle('banned', avatar.banned);
  Object.assign(hero.style, { width: `${128 * k}px`, top: `${feet - 204 * k}px`, marginLeft: `${-64 * k}px` });
  return hero;
}

function home(width, height) {
  const { account, avatar } = S;
  const many = account?.avatars.length > FEW;
  if (!many) S.wide = false;
  const listed = account?.signedIn && account.avatars.length > 0;
  const rows = height > 820 ? 3 : 2;
  const scene = height - (listed ? (S.wide ? rows * 120 - 8 : 112) + 48 : 0);
  const k = Math.max(1, Math.min(4, Math.floor(((scene - 88) / 200) * 2) / 2));
  const feet = scene - 32 * k - 12;
  const tight = scene < 540;

  const [label, action] = act.primary();
  const start = el(html`<button class="launch" ${!action && account && 'disabled'}>${label}</button>`);
  start.onclick = account ? action : () => chooseHotel(start);
  const name = el(html`<h1>${avatar?.name ?? (account ? hotelOf(account).name : 'openclient')}</h1>`);
  name.dataset.room = width / 2 - 60 * k - (width > 1240 ? 40 : 28) - 16;
  const star =
    avatar &&
    el(
      html`<button class="star" aria-label="Favourite" aria-pressed="${account.stars.includes(avatar.id)}">
        ${pixels('star')}
      </button>`,
    );
  if (star)
    star.onclick = () => {
      account.stars = account.stars.includes(avatar.id)
        ? account.stars.filter((id) => id !== avatar.id)
        : [...account.stars, avatar.id];
      save();
      draw();
    };
  const line =
    avatar &&
    el(
      html`<div class="line">
        ${avatar.motto && html`<p>${avatar.motto}</p>`}${avatar.hc && html`<i class="hc">HC</i>`}${avatar.bc && html`<i class="bc">BC</i>`}
      </div>`,
    );
  line?.append(star);
  const who = box('who', name, line, start, S.note && el(html`<p class="note" role="alert">${S.note}</p>`));

  const facts = avatar && factsOf(account, avatar);
  const known = avatar && account.purses[avatar.id];
  const purse =
    known &&
    el(
      html`<ul class="purse">
        ${PURSE.filter(([key]) => known[key] != null).map(([key, title]) => html`<li title="${title}"><img src="icons/${key}.png" alt="${title}" />${number(known[key])}</li>`)}
      </ul>`,
    );
  if (tight && purse) facts.append(purse);
  const stage = box(
    'stage',
    floor(width, scene, feet, k),
    avatar && heroOf(avatar, k, feet),
    who,
    facts,
    !tight && purse,
  );
  stage.style.height = `${scene}px`;
  return [stage, listed && tray(rows, many)].filter(Boolean);
}

function address(tab) {
  const node = el(
    html`<header class="address">
      <button aria-label="Back" ${!tab.back && 'disabled'}>${pixels('left', 2)}</button
      ><button aria-label="Forward" ${!tab.forward && 'disabled'}>${pixels('right', 2)}</button
      ><button aria-label="Reload">${pixels('again', 2)}</button
      ><input class="field" data-focus="address" value="${tab.address}" aria-label="Address" spellcheck="false" />
    </header>`,
  );
  const [back, forward, again] = node.querySelectorAll('button');
  back.onclick = () => shell.go(tab.id, 'back');
  forward.onclick = () => shell.go(tab.id, 'forward');
  again.onclick = () => shell.go(tab.id, 'reload');
  node.querySelector('input').onkeydown = ({ key, target }) => {
    if (key === 'Enter') shell.go(tab.id, /^https?:\/\//.test(target.value) ? target.value : `https://${target.value}`);
  };
  return [node, el(html`<p class="wait">${tab.failed ?? ''}</p>`)];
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
        ><button class="shut" aria-label="Close ${name}">${pixels('close', 1.25)}</button>
      </div>`,
    );
    node.firstElementChild.onclick = () => act.go(tab.id);
    node.lastElementChild.onclick = () => act.closeTab(tab);
    node.onauxclick = (event) => event.button === 1 && act.closeTab(tab);
    return node;
  });
  document.querySelector('.tabs').replaceChildren(start, ...each);
}

function draw() {
  const main = document.querySelector('main');
  const at = new Map(
    [...document.querySelectorAll('[data-keep]')].map((node) => [node.dataset.keep, [node.scrollLeft, node.scrollTop]]),
  );
  const { focus } = document.activeElement?.dataset ?? {};
  const caret = focus && document.activeElement.selectionStart;
  const typed = focus === 'address' ? document.activeElement.value : null;
  const tab = S.tabs.find((each) => each.id === S.view);
  document.documentElement.dataset.colour = hotelOf(tab?.account ?? S.account ?? { hotel: 'com' }).colour;
  tabs();
  main.className = tab?.kind ?? S.view;
  if (tab) main.replaceChildren(...(tab.kind === 'site' ? address(tab) : []));
  else if (S.view === 'home') main.replaceChildren(header(), ...home(main.clientWidth, main.clientHeight));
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
let moved = null;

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
  if (!tab || tab.kind !== 'site') return;
  Object.assign(tab, now, { failed: now.failed ?? (now.loading ? null : tab.failed) });
  if (S.view === id) draw();
});
listen('cookies', async ({ id }) => {
  const tab = tabById(id);
  if (!tab || tab.account.signedIn || !(await act.refresh(tab.account))) return;
  if (S.view === id) S.account = tab.account;
  act.closeTab(tab);
});
listen('external', ({ address: to }) => shell.external(to));
// A client that loads again has lost its connection: the ticket it had is used.
const ended = (id, note) => {
  const tab = tabById(id);
  if (tab?.kind !== 'play') return;
  const here = S.view === id || (S.view === 'home' && S.account === tab.account);
  act.closeTab(tab);
  if (here) act.tell(note);
};
listen('lost', ({ id }) => ended(id, 'Disconnected'));
listen('client', ({ id, name, detail }) => name === 'out' && ended(id, detail || 'Disconnected'));
listen('command', (command) => {
  const tab = tabById(S.view);
  if (command === 'launcher') act.enter(S.account);
  else if (command === 'close') tab ? act.closeTab(tab) : window.close();
  else if (command === 'reload')
    tab
      ? tab.kind === 'play'
        ? act.play(tab.account, tab.avatar)
        : shell.go(tab.id, 'reload')
      : S.account && act.refresh(S.account);
  else if (command.startsWith('tab ')) S.tabs[command.slice(4) - 1] && act.go(S.tabs[command.slice(4) - 1].id);
});

act.onChange(draw);
const { platform } = await shell.ready();
document.documentElement.dataset.platform = platform;
await restore();
await prepare();
S.account = byId(kept.current) ?? shown()[0] ?? null;
S.avatar = S.account && chosen(S.account);
draw();
document.fonts.ready.then(draw);
loadVersions().then(draw, () => {});
const before = kept.settings.reopen ? [...kept.playing] : [];
for (const account of shown()) if (account.signedIn) await act.refresh(account);
for (const { account: id, avatar } of before) {
  const account = byId(id);
  const found = account?.signedIn && account.avatars.find((each) => each.id === avatar);
  if (found) await act.play(account, found, { show: false });
}
