// The app is a folder of files with a signed list. One comes with the program; a newer one is fetched next to it and
// used from the next start. A version that does not come up is left out, and the one before it is used again.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, net } from 'electron';
import { checkFile, readList } from './signed.js';
import { readJson, writeJson } from './store.js';

const SOURCE = process.env.LAUNCHER_APP ?? 'https://habbolab.github.io/launcher/app/';
const BUILT_IN = join(import.meta.dirname, '..', 'app');
const KEY = readFileSync(join(import.meta.dirname, 'app.pub'), 'utf8');
const PATIENCE = Number(process.env.LAUNCHER_PATIENCE) || 20_000;
const HOURS = 6 * 3600_000;
const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; font-src 'self'; form-action 'none'; base-uri 'none'";

export class Bundles {
  #api;
  #folder;
  #current = { version: 0, root: BUILT_IN };
  #timer = null;

  constructor({ api, folder }) {
    this.#api = api;
    this.#folder = folder;
  }

  get #bad() {
    return readJson(join(this.#folder, 'bad.json'), []);
  }

  #open(root) {
    const list = readList(readFileSync(join(root, 'app.json')), readFileSync(join(root, 'app.sig'), 'utf8'), KEY);
    for (const file of Object.keys(list.files)) checkFile(list, file, readFileSync(join(root, file)));
    return { version: list.version, api: list.api, root };
  }

  // The newest version on disk that is whole, signed and made for this program.
  async pick() {
    const { version } = readJson(join(BUILT_IN, 'app.json'), { version: 0 });
    const builtIn = { version, api: this.#api, root: BUILT_IN };
    const fetched = (existsSync(this.#folder) ? readdirSync(this.#folder) : [])
      .filter((name) => /^\d+$/.test(name) && !this.#bad.includes(Number(name)))
      .flatMap((name) => {
        try {
          return [this.#open(join(this.#folder, name))];
        } catch {
          rmSync(join(this.#folder, name), { recursive: true, force: true });
          return [];
        }
      });
    this.#current = [builtIn, ...fetched]
      .filter((each) => each.api <= this.#api)
      .reduce((best, each) => (each.version > best.version ? each : best));
    for (const { version, root } of fetched)
      if (version < this.#current.version) rmSync(root, { recursive: true, force: true });
  }

  async serve(address) {
    const { pathname, host } = new URL(address);
    const file = pathname.slice(1);
    if (host !== 'app' || !/^[\w-]+([./][\w-]+)*$/.test(file) || !existsSync(join(this.#current.root, file)))
      return new Response(null, { status: 404 });
    const response = await net.fetch(pathToFileURL(join(this.#current.root, file)).href);
    const headers = new Headers(response.headers);
    headers.set('cache-control', 'no-store');
    if (extname(file) === '.html') headers.set('content-security-policy', POLICY);
    return new Response(response.body, { headers });
  }

  watch(contents, reload) {
    const fail = async () => {
      if (this.#current.root === BUILT_IN) return;
      writeJson(join(this.#folder, 'bad.json'), [...this.#bad, this.#current.version]);
      await this.pick();
      reload();
    };
    contents.on('did-start-loading', () => {
      clearTimeout(this.#timer);
      this.#timer = setTimeout(fail, PATIENCE);
    });
    contents.once('destroyed', () => clearTimeout(this.#timer));
  }

  // The app says it is up.
  confirm() {
    clearTimeout(this.#timer);
  }

  async update() {
    try {
      await this.#fetch();
    } catch {
      // Offline, or nothing published: the version that is here keeps working.
    }
    setTimeout(() => this.update(), HOURS).unref();
  }

  async #fetch() {
    const get = async (file) => {
      const response = await net.fetch(new URL(file, SOURCE).href, { cache: 'no-store' });
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    };
    const [text, signature] = [await get('app.json'), await get('app.sig')];
    const list = readList(text, signature.toString('utf8'), KEY);
    const target = join(this.#folder, String(list.version));
    if (
      list.version <= this.#current.version ||
      list.api > this.#api ||
      this.#bad.includes(list.version) ||
      existsSync(target)
    )
      return;
    const fresh = join(this.#folder, 'new');
    rmSync(fresh, { recursive: true, force: true });
    const write = (file, data) => {
      mkdirSync(dirname(join(fresh, file)), { recursive: true });
      writeFileSync(join(fresh, file), data);
    };
    for (const file of Object.keys(list.files)) write(file, checkFile(list, file, await get(file)));
    write('app.json', text);
    write('app.sig', signature);
    renameSync(fresh, target);
  }
}
