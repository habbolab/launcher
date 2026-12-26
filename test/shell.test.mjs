import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve, start, within } from './program.mjs';

const folder = () => mkdtempSync(join(tmpdir(), 'launcher-'));
const PAGES = {
  '/page': '<title>page</title>',
  '/link': '<script>location.href = "habbo://open"</script>',
  '/client': '<script>globalThis.openclient = true; given.report("in")</script>',
};

test('the shell keeps logins apart, runs clients, and gives pages nothing', { timeout: 240_000 }, async (t) => {
  let arrived;
  const results = () => new Promise((done) => (arrived = done));
  const site = await serve(t, async (request, response) => {
    const { pathname, search } = new URL(request.url, 'http://x');
    if (process.env.TRACE) console.log(Date.now() % 1e6, request.method, request.url);
    const html = (page) => response.setHeader('content-type', 'text/html').end(`<!doctype html>${page}`);
    if (pathname === '/done') arrived(JSON.parse(await text(request)));
    if (pathname === '/login')
      response.setHeader('set-cookie', `who=${search.slice(1)}; HttpOnly; SameSite=Lax; Max-Age=9999; Path=/`);
    if (PAGES[pathname]) return html(PAGES[pathname]);
    if (pathname === '/who') return response.end(/who=(\w)/.exec(request.headers.cookie)?.[1] ?? 'nobody');
    if (pathname === '/echo') {
      const { origin, referer, 'content-type': type } = request.headers;
      return response.end(JSON.stringify({ method: request.method, origin, referer, type, body: await text(request) }));
    }
    if (pathname === '/missing') response.statusCode = 404;
    response.end('ok');
  });
  const data = folder();
  writeFileSync(join(data, 'state.json'), JSON.stringify({ site }));
  const env = { LAUNCHER_DATA: data, LAUNCHER_DIR: join(import.meta.dirname, 'shell') };
  const run = async () => {
    const program = start(env);
    try {
      return await within(110, results(), 'the shell');
    } finally {
      await program.stop();
    }
  };

  const { kept: _, platform, ...got } = await run();
  assert.match(platform, /^(macos|windows|linux) number$/);
  assert.match(got.unreachable, /can not be reached/);
  assert.match(got['not a client'], /no client/);
  assert.equal(got.refuses.length, 4);
  for (const reason of got.refuses) assert.equal(typeof reason, 'string');
  delete got.unreachable;
  delete got['not a client'];
  delete got.refuses;
  assert.deepEqual(got, {
    clear: ['nobody', 'nobody'],
    plain: 'nobody',
    login: ['A', 'B'],
    post: { method: 'POST', origin: site, referer: `${site}/from`, type: 'application/json', body: '{"a":1}' },
    status: 404,
    tab: 'C',
    link: 'habbo://open',
    client: { ticket: 't', stored: 0 },
    error: 'oops',
    'page can not call': 'closed',
    external: 'https://example.test/',
    mute: [null, null],
    hidden: true,
    'two clients': ['u', 't'],
    'loads again': 'lost',
    close: 'there is no client second',
  });
  assert.equal((await run()).kept, 'C', 'who logged in is logged in at the next start');
});

test(
  'a newer app is used from the next start, and one that does not come up is left out',
  { timeout: 120_000 },
  async (t) => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    let arrived;
    let files = {};
    const site = await serve(t, (request, response) => {
      const { pathname } = new URL(request.url, 'http://x');
      if (pathname.startsWith('/up/')) arrived?.(pathname.slice(4));
      const file = files[pathname.slice('/app/'.length)];
      if (!file) response.statusCode = 404;
      response.end(file);
    });
    const page = (version, works = true) => ({
      'index.html': '<!doctype html><script type="module" src="main.js"></script>',
      'main.js': works
        ? `await window.shell.call('ready'); await window.shell.call('request', null, { address: '${site}/up/${version}' });`
        : 'throw new Error("broken")',
    });
    const release = (version, works) => {
      const app = page(version, works);
      const hash = (data) => createHash('sha256').update(data).digest('hex');
      const hashes = Object.fromEntries(Object.entries(app).map(([name, data]) => [name, hash(data)]));
      const list = JSON.stringify({ version, api: 1, files: hashes });
      files = { ...app, 'app.json': list, 'app.sig': sign(null, Buffer.from(list), privateKey).toString('base64') };
    };
    const near = folder();
    for (const [name, content] of Object.entries(page(1))) writeFileSync(join(near, name), content);
    const data = folder();
    const has = (version) => existsSync(join(data, 'app', String(version), 'app.sig'));
    const env = {
      LAUNCHER_DATA: data,
      LAUNCHER_DIR: near,
      LAUNCHER_APP: `${site}/app/`,
      LAUNCHER_KEY: publicKey.export({ type: 'spki', format: 'pem' }),
    };
    const run = async (fetches) => {
      const up = new Promise((done) => (arrived = done));
      const program = start(env);
      try {
        const version = await within(30, up, 'the app');
        for (let tries = 0; fetches && !has(fetches); tries++) {
          if (tries > 100) throw new Error(`version ${fetches} was not fetched`);
          await new Promise((done) => setTimeout(done, 100));
        }
        return version;
      } finally {
        await program.stop();
      }
    };

    release(7);
    assert.equal(await run(7), '1');
    assert.equal(await run(), '7');

    release(8, false);
    assert.equal(await run(8), '7');
    assert.equal(await run(), '7', 'the broken one makes place for the one before');
    assert.deepEqual(JSON.parse(readFileSync(join(data, 'app', 'bad.json'), 'utf8')), [8]);

    release(9);
    files['main.js'] += ' ';
    await run();
    assert.ok(!has(9), 'a file that is not the signed one is not kept');

    writeFileSync(join(data, 'app', '7', 'main.js'), 'changed');
    assert.equal(await run(), '1', 'a changed file is not run');
  },
);
