import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { matches, withHeaders } from '../shell/headers.js';
import { checkFile, readList } from '../shell/signed.js';

globalThis.window = { shell: { on() {}, call() {} } };
const habbo = await import('../app/habbo.js');
const { originRules, seedFor, versionOf } = await import('../app/openclient.js');
const { kept, newAccount, roster } = await import('../app/state.js');

test('a list is read only with the signature of the project, and a file only with its hash', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const signed = (list, key = privateKey) => {
    const text = Buffer.from(JSON.stringify(list));
    return [text, sign(null, text, key).toString('base64'), publicKey];
  };
  const files = { 'a.js': createHash('sha256').update('a').digest('hex') };
  const list = readList(...signed({ version: 2, api: 1, files }));
  assert.equal(list.version, 2);
  assert.equal(checkFile(list, 'a.js', 'a'), 'a');
  assert.throws(() => checkFile(list, 'a.js', 'b'), /not the signed one/);
  assert.throws(
    () => readList(...signed({ version: 2, api: 1, files }, generateKeyPairSync('ed25519').privateKey)),
    /not signed/,
  );
  for (const name of ['../a.js', '/a.js', 'a//b', '.a'])
    assert.throws(() => readList(...signed({ version: 2, api: 1, files: { [name]: '' } })), /not a file name/);
});

test('headers change by address, whatever the case of their names', () => {
  assert.ok(matches('wss://game-nl.habbo.com*', 'wss://game-nl.habbo.com:30001/websocket'));
  assert.ok(!matches('https://www.habbo.nl/*', 'https://www.habbo.nl.evil.test/'));
  assert.deepEqual(withHeaders({ origin: 'a', Accept: 'b' }, { Origin: 'c' }), { Accept: 'b', Origin: 'c' });
  const origin = (address) => originRules().find((rule) => rule.send && matches(rule.match, address))?.send.Origin;
  assert.equal(origin('wss://game-us.habbo.com:30001/websocket'), 'https://www.habbo.com');
  assert.equal(origin('wss://game-br.habbo.com:30001/websocket'), 'https://www.habbo.com.br');
  assert.equal(origin('wss://game-s1.habbo.com:30001/websocket'), 'https://sandbox.habbo.com');
  assert.equal(origin('wss://game-es.habbo.com:30001/websocket'), 'https://www.habbo.es');
});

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
    gamedataUrl: 'https://sandbox.habbo.com',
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
