// What Habbo's website gives an account: who it is, its avatars, their purse, and a ticket to go into the hotel.
import { hotelOf } from './hotels.js';
import { shell } from './shell.js';

export class SignedOut extends Error {}
export class Busy extends Error {}
export class Missing extends Error {}

const text = (value) => (typeof value === 'string' ? value : '');
const amount = (value) =>
  Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.max(0, Number(value)) : null;
const count = (value) => (Array.isArray(value) ? value.length : null);

async function ask(account, path, { method = 'GET', body } = {}) {
  const { site } = hotelOf(account);
  const answer = await shell.request(account.id, {
    address: `${site}${path}`,
    method,
    headers: {
      accept: 'application/json, text/plain, */*',
      referer: `${site}/settings/avatars`,
      ...(method === 'GET' ? {} : { origin: site }),
      ...(body ? { 'content-type': 'application/json;charset=utf-8' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (answer.status === 401 || answer.status === 403) throw new SignedOut('Signed out');
  if (answer.status === 429) throw new Busy('Habbo asks to wait a moment');
  if (answer.status === 404) throw new Missing('Habbo does not have this');
  if (answer.status < 200 || answer.status > 299) throw new Error(`Habbo answered ${answer.status}`);
  return answer.text ? JSON.parse(answer.text) : null;
}

export const toAvatar = (raw) => ({
  id: text(raw.uniqueId),
  name: text(raw.name),
  figure: text(raw.figureString),
  motto: text(raw.motto).replaceAll('\n', ' '),
  hc: raw.habboClubMember === true,
  bc: raw.buildersClubMember === true,
  banned: raw.banned === true,
  since: text(raw.creationTime),
  last: text(raw.lastWebAccess),
});

export function toFacts({ user, ...lists } = {}) {
  if (!user?.uniqueId) return null;
  return {
    id: text(user.uniqueId),
    level: amount(user.currentLevel),
    percent: amount(user.currentLevelCompletePercent),
    friends: count(lists.friends),
    rooms: count(lists.rooms),
    badges: count(lists.badges),
  };
}

// The avatar the website is on, with its facts, and all avatars of the account.
export async function session(account) {
  const facts = toFacts(await ask(account, '/api/user/profile'));
  if (!facts) throw new SignedOut('Signed out');
  const list = await ask(account, '/api/user/avatars');
  return {
    used: facts.id,
    facts,
    avatars: (Array.isArray(list) ? list : []).map(toAvatar).filter((avatar) => avatar.id && avatar.name),
  };
}

export async function factsOf(account, avatar) {
  const path =
    avatar.id === account.used ? '/api/user/profile' : `/api/public/users/${encodeURIComponent(avatar.id)}/profile`;
  return toFacts(await ask(account, path));
}

export async function purse(account) {
  const raw = (await ask(account, '/shopapi/purse')) ?? {};
  return {
    credits: amount(raw.creditBalance),
    diamonds: amount(raw.diamondBalance),
    hc: amount(raw.habboClubDays),
    bc: amount(raw.buildersClubDays),
    silver: amount(raw.silverBalance),
  };
}

// Puts the website on an avatar, which can have changed there since. Habbo wants the avatar's record back as it gave it.
export async function use(account, avatar) {
  const now = toFacts(await ask(account, '/api/user/profile'));
  if (!now) throw new SignedOut('Signed out');
  if (now.id === avatar.id) return;
  const list = await ask(account, '/api/user/avatars');
  const record = list.find((each) => each.uniqueId === avatar.id);
  if (!record) throw new Error(`${avatar.name} is not on this account any more`);
  await ask(account, '/api/user/avatars/select', { method: 'POST', body: record });
}

// `hhnl.1a2b-3c4d.v4.name`, or a link that holds the server and the rest.
export function readTicket(given) {
  let raw = String(given ?? '')
    .trim()
    .replaceAll('&amp;', '&');
  if (raw.startsWith('habbo:')) {
    const { searchParams } = new URL(raw);
    raw = `${searchParams.get('server') ?? ''}.${searchParams.get('token') ?? ''}`;
  }
  const found = /^(hh[a-z0-9]{2})\.([a-z0-9-]{16,120}\.v\d+)(?:\..*)?$/i.exec(raw);
  if (!found) throw new Error('Habbo gave no ticket');
  return { server: found[1].toLowerCase(), ticket: found[2] };
}

export async function ticket(account) {
  const answer = await ask(account, '/api/client/clientnative/url', { method: 'POST' });
  return readTicket(answer?.ticket ?? answer?.url);
}

export const picture = (figure) =>
  `https://www.habbo.com/habbo-imaging/avatarimage?${new URLSearchParams({ figure, size: 'l', direction: 2, head_direction: 2, gesture: 'sml' })}`;
