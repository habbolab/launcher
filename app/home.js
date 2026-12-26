// The main screen: the chosen avatar on its floor, and the avatars of the account under it.
import * as act from './actions.js';
import { box, el, html, pixels } from './dom.js';
import { picture } from './habbo.js';
import { hotelOf } from './hotels.js';
import { roster, S, save, tabOf } from './state.js';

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

function tray(rows, many, redraw) {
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
      redraw();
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

export function home(width, height, redraw) {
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
  start.onclick = account ? action : () => act.chooseHotel(start);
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
      redraw();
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
  return [stage, listed && tray(rows, many, redraw)].filter(Boolean);
}
