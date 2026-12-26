import { app } from 'electron';

const { logins, CLIENT } = JSON.parse(process.env.TEST_HOTEL);
const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } });
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
globalThis.asked = [];
globalThis.offline = false;
let next = 0;

app.on('session-created', (jar) => {
  let login = null;
  let used = 0;
  jar.protocol.handle('https', async (request) => {
    const { hostname, pathname } = new URL(request.url);
    if (!pathname.includes('avatarimage')) globalThis.asked.push(`${request.method} ${hostname}${pathname}`);
    if (pathname.includes('avatarimage')) return new Response(PIXEL, { headers: { 'content-type': 'image/png' } });
    if (hostname === 'habbolab.github.io' && pathname.startsWith('/openclient'))
      return new Response(CLIENT, { headers: { 'content-type': 'text/html' } });
    if (pathname.endsWith('/versions.json')) return json({ protocols: ['147', '148', '145'] });
    if (!/^www\.habbo\./.test(hostname)) return new Response(null, { status: 404 });
    if (globalThis.offline) return Response.error();
    if (pathname === '/login') {
      login = logins[next++ % logins.length];
      await jar.cookies.set({
        url: `https://${hostname}`,
        name: 'session',
        value: 'x',
        expirationDate: Date.now() / 1000 + 9999,
      });
      return json({});
    }
    if (pathname === '/')
      return new Response('<!doctype html><title>Habbo</title><button onclick="fetch(`/login`)">Log in</button>', {
        headers: { 'content-type': 'text/html' },
      });
    if (!login && (await jar.cookies.get({ name: 'session' })).length) login = logins[0];
    if (!login) return json({}, 401);
    const user = login[used];
    const facts = (each) => ({
      user: { ...each, currentLevel: 24, currentLevelCompletePercent: 60 },
      friends: [1, 2, 3],
      rooms: [1],
      badges: [1, 2],
    });
    if (pathname === '/api/user/profile') return json(facts(user));
    if (pathname === '/api/user/avatars') return json(login);
    if (pathname === '/elsewhere') used = login.length - 1;
    if (pathname === '/api/user/avatars/select') {
      const { uniqueId } = await request.json();
      used = login.findIndex((each) => each.uniqueId === uniqueId);
      return json({});
    }
    if (pathname === '/shopapi/purse')
      return json({
        creditBalance: 1204,
        diamondBalance: '86',
        habboClubDays: 31,
        buildersClubDays: 0,
        silverBalance: null,
      });
    if (pathname === '/api/client/clientnative/url')
      return json({
        ticket: `hhnl.1234abcd-1234-1234-1234-${String(globalThis.asked.length).padStart(12, '0')}.v4.${user.name}`,
      });
    return json({ error: 'not-found' }, 404);
  });
});
await import('../shell/main.js');
