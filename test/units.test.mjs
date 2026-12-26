import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { shell: { on() {}, call() {} } };
const habbo = await import('../app/habbo.js');
const { seedFor, versionOf } = await import('../app/openclient.js');
const { kept, newAccount, roster } = await import('../app/state.js');

test('a ticket comes as text or as a link, and says which server it is for', () => {
  const ticket = '1234abcd-1234-1234-1234-123456789abc.v4';
  assert.deepEqual(habbo.readTicket(`hhnl.${ticket}.Muts.x`), { server: 'hhnl', ticket });
  assert.deepEqual(habbo.readTicket(`habbo://open?server=hhs1&amp;token=${ticket}`), { server: 'hhs1', ticket });
  for (const wrong of ['', null, ticket, 'hhnl.x.v4']) assert.throws(() => habbo.readTicket(wrong), /no ticket/);
});

test('what Habbo leaves out stays unknown', () => {
  assert.deepEqual(habbo.toFacts({ user: { uniqueId: 'a', currentLevel: 3 }, friends: [1] }), {
    id: 'a',
    level: 3,
    percent: null,
    friends: 1,
    rooms: null,
    badges: null,
  });
  assert.equal(habbo.toFacts({ user: {} }), null);
  assert.equal(habbo.toAvatar({ uniqueId: 'a', name: 'b' }).motto, '');
});

test('the sandbox takes the beta, unless the account or the settings say otherwise', () => {
  const [normal, sandbox] = [newAccount('nl'), newAccount('sandbox')];
  assert.deepEqual([versionOf(normal), versionOf(sandbox)], ['auto', 'beta']);
  kept.settings.version = '145';
  assert.equal(versionOf(sandbox), '145');
  assert.equal(versionOf({ ...normal, version: '147' }), '147');
  kept.settings.version = '';
  const { session } = seedFor(sandbox, { server: 'hhs1', ticket: 't' }).globals.openclientLaunch;
  assert.deepEqual(session, {
    server: 'hhs1',
    ticket: 't',
    websocketUrl: 'wss://game-s1.habbo.com:30001/websocket',
    websiteUrl: 'https://sandbox.habbo.com',
    gamedataUrl: 'https://habbolab.github.io/gamedata/sandbox',
  });
});

test('favourites come first, then the last used, and banned ones last', () => {
  const avatar = (id, last, banned = false) => ({ id, name: id, last, banned });
  const account = {
    stars: ['c'],
    avatars: [avatar('a', '2020-01-01'), avatar('b', '2024-01-01'), avatar('c', ''), avatar('d', '2025-01-01', true)],
  };
  assert.deepEqual(
    roster(account).map(({ id }) => id),
    ['c', 'b', 'a', 'd'],
  );
  assert.deepEqual(
    roster(account, 'B').map(({ id }) => id),
    ['b'],
  );
});
