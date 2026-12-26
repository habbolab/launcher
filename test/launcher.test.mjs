import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { avatars, launch } from './hotel.mjs';

async function inTab(program, part, code) {
  for (let tries = 0; !(await count(program, part)); tries++) {
    if (tries > 50) throw new Error(`there is no tab on ${part}`);
    await new Promise((done) => setTimeout(done, 100));
  }
  return program.evaluate(
    ({ webContents }, [part, code]) =>
      webContents
        .getAllWebContents()
        .find((each) => each.getURL().includes(part))
        .executeJavaScript(code),
    [part, code],
  );
}
const count = (program, part) =>
  program.evaluate(
    ({ webContents }, part) => webContents.getAllWebContents().filter((each) => each.getURL().includes(part)).length,
    part,
  );
const text = (page, selector) => page.locator(selector).innerText();
async function logIn(page, program, hotel = 'Habbo.nl') {
  await page.click('.plus');
  await page.click(`.list >> text="${hotel}"`);
  await page.waitForSelector('.address');
  await page.waitForFunction(() => document.querySelector('.address input').value.includes('habbo'));
  await inTab(program, 'www.habbo.', 'fetch("/login")');
  await page.waitForSelector('.launch:has-text("Play")');
}

test('log in once, play, switch: one avatar of an account is in the hotel at a time', async (t) => {
  const { page, program, asked } = await launch(t);
  assert.equal(await text(page, '.launch'), 'Add account');
  await logIn(page, program);
  assert.equal(await text(page, 'h1'), 'Muts');
  assert.match(await text(page, '.line'), /Muts & co <b>/);
  assert.match(await text(page, '.facts'), /Level 24/);
  await page.waitForSelector('.purse');
  assert.match(await text(page, '.purse'), /1,204/);
  assert.equal(await count(program, 'www.habbo.nl'), 0, 'the login tab is gone');

  await page.click('.launch');
  await page.waitForSelector('main.play');
  const given = await inTab(program, '/openclient/', 'given');
  assert.equal(given.launch.server, 'hhnl');
  assert.equal(JSON.parse(given.trying).ticket, given.launch.ticket);
  await page.click('.tab.start');
  assert.equal(await text(page, '.launch'), 'Go to tab');
  await page.click('.slot >> text=Vlechtje');
  assert.equal(await text(page, '.launch'), 'Switch');
  await page.click('.launch');
  await page.waitForSelector('main.play');
  const next = await inTab(program, '/openclient/', 'given');
  assert.equal(await count(program, '/openclient/'), 1);
  assert.equal(await page.locator('.tab').count(), 2);
  assert.ok((await asked()).includes('POST www.habbo.nl/api/user/avatars/select'));
  assert.notEqual(next.launch.ticket, given.launch.ticket);

  await inTab(program, '/openclient/', 'location.reload()').catch(() => {});
  await page.waitForSelector('.note');
  assert.equal(await text(page, '.note'), 'Disconnected');
  assert.equal(await count(program, '/openclient/'), 0);
});

test('accounts are apart from each other, and all come back at the next start', async (t) => {
  const logins = [avatars(['Muts', 'Vlechtje']), avatars(['Pompon'])];
  const { page, program, data } = await launch(t, { logins });
  await logIn(page, program);
  await page.click('.launch');
  await page.waitForSelector('main.play');
  await page.click('.tab.start');
  await logIn(page, program, 'Habbo.com');
  assert.equal(await text(page, 'h1'), 'Pompon');
  assert.equal(await page.locator('.logins [data-login]').count(), 2);
  await page.waitForTimeout(500);
  await program.close();
  const state = JSON.parse(readFileSync(join(data, 'state.json'), 'utf8'));
  assert.equal(state.playing.length, 1);
  assert.doesNotMatch(JSON.stringify(state), /\.v4/, 'no ticket is kept');

  const again = await launch(t, { logins, data });
  await again.page.waitForSelector('.tab:not(.start)');
  assert.equal(await again.page.locator('.logins [data-login]').count(), 2);
  const { launch: given } = await inTab(again.program, '/openclient/', 'given');
  assert.equal(given.server, 'hhnl', 'who was playing plays again');
});

test('extensions are the ones of openclient, and settings are kept', async (t) => {
  const { page, data } = await launch(t);
  await page.click('[data-go=extensions]');
  await page.click('[data-shelf=Store]');
  await page.click('[data-install=outfits]');
  await page.waitForSelector('[data-remove=outfits]');
  await page.click('[data-enable=outfits]');
  await page.waitForSelector('[data-enable=outfits]:not(:checked)');
  await page.click('[data-go=settings]');
  await page.selectOption('[data-set=version]', '145');
  await page.fill('[data-set=openclient]', 'nonsense');
  await page.press('[data-set=openclient]', 'Tab');
  assert.equal(await page.inputValue('[data-set=openclient]'), 'https://habbolab.github.io/openclient/');
  await page.waitForTimeout(500);
  assert.equal(JSON.parse(readFileSync(join(data, 'state.json'), 'utf8')).settings.version, '145');
});

test('background tabs are silent only while that is wanted, and a client that does not load is closed', async (t) => {
  const { page, program } = await launch(t);
  const muted = () =>
    program.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .find((each) => each.getURL().includes('/openclient/'))
        .isAudioMuted(),
    );
  await logIn(page, program);
  await page.click('.launch');
  await page.waitForSelector('main.play');
  await inTab(program, '/openclient/', 'given');
  await page.click('.tab.start');
  await page.waitForSelector('main.home');
  assert.equal(await muted(), true);
  await page.click('[data-go=settings]');
  await page.click('[data-toggle=mute]');
  await page.click('.tab:not(.start) button');
  assert.equal(await muted(), false);
  await page.click('.tab.start');
  assert.equal(await muted(), false);

  await page.click('.tab .shut');
  await page.click('[data-go=settings]');
  await page.fill('[data-set=openclient]', 'http://127.0.0.1:9/');
  await page.press('[data-set=openclient]', 'Tab');
  await page.click('[data-go=home]');
  await page.click('.launch');
  await page.waitForSelector('.note');
  assert.equal(await page.locator('.tab').count(), 1);
});

test('typing searches a big account, and the arrows and the grid go through it', async (t) => {
  const names = Array.from({ length: 104 }, (_, index) => `Habbo${index}`);
  const { page, program } = await launch(t, { logins: [avatars(names)] });
  await logIn(page, program);
  await page.keyboard.press('ArrowRight');
  assert.equal(await text(page, 'h1'), 'Habbo1');
  await page.keyboard.type('habbo10');
  assert.equal(await page.locator('.slot').count(), 5);
  assert.equal(await text(page, 'h1'), 'Habbo10');
  await page.keyboard.press('Escape');
  await page.click('.all');
  assert.equal(await page.locator('.strip.wide .slot').count(), 104);
});

// The newer app is this one, signed with a key made here: the launcher is copied and given that key.
async function publish(t, change) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const copy = mkdtempSync(join(tmpdir(), 'launcher-copy-'));
  for (const part of ['shell', 'app', 'test', 'package.json'])
    cpSync(join(import.meta.dirname, '..', part), join(copy, part), { recursive: true });
  writeFileSync(join(copy, 'shell', 'app.pub'), publicKey.export({ type: 'spki', format: 'pem' }));
  for (const name of ['app.json', 'app.sig']) rmSync(join(copy, 'app', name), { force: true });
  const site = join(copy, 'site');
  cpSync(join(copy, 'app'), site, { recursive: true });
  writeFileSync(join(copy, 'app', 'app.json'), '{"version":1}');
  change(site);
  const files = readdirSync(site, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(site.length + 1)
        .replaceAll('\\', '/'),
    );
  const list = Buffer.from(
    JSON.stringify({
      version: 7,
      api: 1,
      files: Object.fromEntries(
        files.map((file) => [
          file,
          createHash('sha256')
            .update(readFileSync(join(site, file)))
            .digest('hex'),
        ]),
      ),
    }),
  );
  writeFileSync(join(site, 'app.json'), list);
  writeFileSync(join(site, 'app.sig'), sign(null, list, privateKey).toString('base64'));
  const server = createServer((request, response) => {
    const file = join(site, request.url.slice(1));
    existsSync(file) ? response.end(readFileSync(file)) : response.writeHead(404).end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  return { env: { LAUNCHER_APP: `http://127.0.0.1:${server.address().port}/`, LAUNCHER_ROOT: copy }, site };
}
const until = async (check) => {
  for (let tries = 0; !check(); tries++) {
    if (tries > 100) throw new Error('it did not happen');
    await new Promise((done) => setTimeout(done, 100));
  }
};

test('a newer app is there at the next start, one that is broken is left out again', async (t) => {
  const { env } = await publish(t, (site) =>
    writeFileSync(join(site, 'style.css'), `${readFileSync(join(site, 'style.css'), 'utf8')}\n:root { --new: yes; }`),
  );
  const first = await launch(t, { env });
  await until(() => existsSync(join(first.data, 'app', '7')));
  await first.program.close();
  const isNew = (page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--new'));
  const second = await launch(t, { env: { ...env, LAUNCHER_APP: 'https://none.test/' }, data: first.data });
  assert.equal(await isNew(second.page), 'yes');
  await second.program.close();

  writeFileSync(join(first.data, 'app', '7', 'main.js'), 'changed');
  const third = await launch(t, { env: { ...env, LAUNCHER_APP: 'https://none.test/' }, data: first.data });
  assert.equal(await isNew(third.page), '', 'a changed file is not run');
});

test('an app that does not come up makes place for the one before', async (t) => {
  const { env } = await publish(t, (site) => writeFileSync(join(site, 'main.js'), 'throw new Error("broken")'));
  const first = await launch(t, { env });
  await until(() => existsSync(join(first.data, 'app', '7')));
  await first.program.close();
  const second = await launch(t, { env: { ...env, LAUNCHER_PATIENCE: '1500' }, data: first.data });
  assert.equal(await text(second.page, '.launch'), 'Add account');
  assert.deepEqual(JSON.parse(readFileSync(join(first.data, 'app', 'bad.json'), 'utf8')), [7]);
});
