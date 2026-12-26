import test from 'node:test';
import assert from 'node:assert/strict';
import { avatars, launch } from './hotel.mjs';

const text = (page, selector) => page.locator(selector).innerText();
const until = async (check) => {
  for (let tries = 0; !check(); tries++) {
    if (tries > 100) throw new Error('it did not happen');
    await new Promise((done) => setTimeout(done, 50));
  }
};
const menu = async (page, name) => {
  await page.click('[data-login][aria-pressed=true]');
  await page.click(`.list >> text=${name}`);
};
const selected = (hotel) => hotel.asked.filter((each) => each.endsWith('/avatars/select')).length;

test('log in once, play, switch: one avatar of an account is in the hotel at a time', async (t) => {
  const { page, hotel, shell, tell, find, logIn } = await launch(t);
  assert.equal(await text(page, '.launch'), 'Add account');
  await logIn();
  assert.equal(await text(page, 'h1'), 'Muts');
  assert.match(await text(page, '.line'), /Muts & co <b>/);
  assert.match(await text(page, '.facts'), /Level 24/);
  assert.match(await text(page, '.purse'), /1,204/);
  assert.equal(shell.tabs.size, 0, 'the login tab is gone');

  await page.click('.launch');
  await page.waitForSelector('main.play');
  const [first] = find('play');
  const { session } = first.seed.globals.openclientLaunch;
  assert.equal(session.server, 'hhnl');
  assert.equal(shell.shown, first.id);
  await page.click('.tab.start');
  assert.equal(await text(page, '.launch'), 'Go to tab');
  await page.click('.slot >> text=Vlechtje');
  assert.equal(await text(page, '.launch'), 'Switch');
  await page.click('.launch');
  await page.waitForSelector('main.play');
  const clients = find('play');
  assert.equal(clients.length, 1);
  assert.equal(await page.locator('.tab').count(), 2);
  assert.equal(selected(hotel), 1);
  assert.notEqual(clients[0].seed.globals.openclientLaunch.session.ticket, session.ticket);

  await tell('lost', { id: first.id });
  await page.waitForSelector('.note');
  assert.equal(await text(page, '.note'), 'Disconnected');
  assert.equal(shell.tabs.size, 0);
  await until(() => shell.state);
  assert.ok(!JSON.stringify(shell.state).includes(session.ticket), 'no ticket is kept');
});

test('the avatar that is played is the one on the screen, whatever the website was on', async (t) => {
  const { page, hotel, logIn } = await launch(t);
  hotel.use(await logIn(), 'Vlechtje');
  assert.equal(await text(page, 'h1'), 'Muts');
  await page.click('.launch');
  await page.waitForSelector('main.play');
  assert.equal(selected(hotel), 1);
});

test('what is known stays when Habbo can not be reached, and it is said', async (t) => {
  const { page, hotel, logIn } = await launch(t);
  await logIn();
  await page.waitForSelector('.facts dl');
  hotel.offline = true;
  await menu(page, 'Refresh');
  await page.waitForSelector('.note');
  assert.equal(await text(page, '.note'), 'www.habbo.nl can not be reached');
  assert.match(await text(page, '.facts'), /Level 24/);
  await page.click('.launch');
  await page.waitForSelector('.launch:has-text("Play")');
  assert.equal(await page.locator('.tab').count(), 1);
});

test('signing out forgets the avatars, and Habbo asks to log in again', async (t) => {
  const { page, logIn } = await launch(t);
  await logIn();
  await menu(page, 'Sign out');
  await page.waitForSelector('.launch:has-text("Log in")');
  assert.equal(await page.locator('.slot').count(), 0);
});

test('Enter in a form does what the form is for', async (t) => {
  const { page, logIn } = await launch(t);
  await logIn();
  await menu(page, 'Adjust');
  await page.fill('[name=label]', 'Trading');
  await page.press('[name=label]', 'Enter');
  await page.waitForSelector('[data-login]:has-text("Trading")');
  assert.equal(await page.locator('.sheet').count(), 0);
});

test('accounts are apart from each other, and all come back at the next start', async (t) => {
  const { page, hotel, shell, logIn } = await launch(t);
  await logIn();
  await page.click('.launch');
  await page.waitForSelector('main.play');
  await page.click('.tab.start');
  await logIn('Habbo.com', avatars(['Pompon']));
  assert.equal(await text(page, 'h1'), 'Pompon');
  await until(() => shell.state?.accounts.length === 2 && shell.state.accounts.every((each) => each.signedIn));

  const again = await launch(t, { state: shell.state, hotel });
  await again.page.waitForSelector('.tab:not(.start)');
  assert.equal(await again.page.locator('[data-login]').count(), 2);
  assert.equal(await text(again.page, 'h1'), 'Pompon');
  await until(() => again.find('play').length === 1);
});

test('extensions are the ones of openclient, and settings are kept', async (t) => {
  const { page, shell } = await launch(t);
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
  await until(() => shell.state?.settings.version === '145');
});

test('background tabs are silent only while that is wanted, and a client that does not load is closed', async (t) => {
  const { page, tell, find, logIn } = await launch(t);
  await logIn();
  await page.click('.launch');
  await page.waitForSelector('main.play');
  const muted = () => find('play')[0].muted;
  await page.click('.tab.start');
  await until(() => muted());
  await page.click('[data-go=settings]');
  await page.click('[data-toggle=mute]');
  await until(() => !muted());
  await page.click('.tab:not(.start) button');
  await tell('tab', { id: find('play')[0].id, failed: 'The page does not load' });
  await page.waitForSelector('.note');
  assert.equal(await text(page, '.note'), 'The page does not load');
  assert.equal(await page.locator('.tab').count(), 1);
});

test('the address of a site is the one it is on, and links to the hotel go into the hotel', async (t) => {
  const { page, tell, find, logIn } = await launch(t);
  await logIn();
  await menu(page, 'Website');
  await page.waitForSelector('.address');
  const [{ id }] = find('site');
  await page.fill('.address input', 'elsewhere.test');
  await page.press('.address input', 'Enter');
  await until(() => find('site')[0].address === 'https://elsewhere.test');
  await tell('tab', { id, address: 'https://other.test/' });
  assert.equal(await page.inputValue('.address input'), 'https://other.test/');
  await tell('link', { id, address: 'habbo://open' });
  await page.waitForSelector('main.play');
});

test('typing searches a big account, and the arrows and the grid go through it', async (t) => {
  const { page, logIn } = await launch(t);
  await logIn('Habbo.nl', avatars(Array.from({ length: 104 }, (_, index) => `Habbo${index}`)));
  await page.keyboard.press('ArrowRight');
  assert.equal(await text(page, 'h1'), 'Habbo1');
  await page.keyboard.type('habbo10');
  assert.equal(await page.locator('.slot').count(), 5);
  assert.equal(await text(page, 'h1'), 'Habbo10');
  await page.keyboard.press('Escape');
  await page.click('.all');
  assert.equal(await page.locator('.strip.wide .slot').count(), 104);
});
