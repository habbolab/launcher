import * as act from './actions.js';
import { community } from './community.js';
import { el, html, on } from './dom.js';
import { HOTELS, hotelOf } from './hotels.js';
import { clearCache, clearStorage, extensions, leave } from './openclient.js';
import { shell } from './shell.js';
import { DEFAULTS, kept, labelOf, S, save, USUAL } from './state.js';
import { loadVersions, versionOptions } from './versions.js';

const LASTS = 5 * 60_000;
const title = (word) => word[0].toUpperCase() + word.slice(1);

// What a page shows is asked for once in a while, and drawn when it is there.
const loaded = new Map();
function use(key, ask, redraw) {
  const known = loaded.get(key);
  if (known && Date.now() - known.at < LASTS) return known;
  const entry = { value: null, error: '', at: Date.now() };
  loaded.set(key, entry);
  ask()
    .then((value) => (entry.value = value))
    .catch((error) => (entry.error = act.reason(error)))
    .finally(redraw);
  return entry;
}
const retry = (...keys) => keys.forEach((key) => loaded.get(key)?.error && loaded.delete(key));
const waiting = ({ value, error }) =>
  error ? html`<p class="empty">${error}</p>` : value ? null : html`<p class="empty">Loading</p>`;

function news(redraw) {
  const entry = use(`${S.part} ${S.hotel}`, () => community(S.part, S.hotel), redraw);
  const page = el(
    html`<section class="page" data-keep="page">
      <header>
        <div class="seg">
          ${['news', 'rooms', 'photos'].map((part) => html`<button data-part="${part}" aria-pressed="${S.part === part}">${title(part)}</button>`)}
        </div>
        <select class="field" aria-label="Hotel">
          ${HOTELS.filter((hotel) => !hotel.beta).map((hotel) => html`<option value="${hotel.id}" ${S.hotel === hotel.id && 'selected'}>${hotel.name}</option>`)}
        </select>
      </header>
      ${waiting(entry) ?? html`<div class="cards">${entry.value.map((item, index) => html`<button data-item="${index}"><img src="${item.image}" alt="" loading="lazy" /><b>${item.name}</b></button>`)}</div>`}
    </section>`,
  );
  on(page, '[data-part]', (button) => {
    S.part = button.dataset.part;
    retry(`${S.part} ${S.hotel}`);
    redraw();
  });
  on(page, '[data-item]', (button) => {
    const { address } = entry.value[button.dataset.item];
    const account = [S.account, ...kept.accounts].find((each) => each && !each.archived && each.hotel === S.hotel);
    account ? act.site(account, address) : shell.external(address);
  });
  page.querySelector('select').onchange = ({ target }) => {
    S.hotel = target.value;
    redraw();
  };
  return page;
}

const working = new Set();
async function work(key, action, redraw) {
  working.add(key);
  S.note = '';
  redraw();
  try {
    await action();
  } catch (error) {
    S.note = act.reason(error);
  }
  working.delete(key);
  redraw();
}
const change = (key, action, redraw) =>
  work(
    key,
    async () => {
      await action();
      loaded.set('installed', { value: await extensions.installed(), error: '', at: Date.now() });
    },
    redraw,
  );
const readFile = (file) =>
  new Promise((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done({ name: file.name, data: reader.result.split(',')[1] ?? '' });
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(file);
  });

function shelf(redraw) {
  const installed = use('installed', extensions.installed, redraw);
  const entry = S.shelf === 'Store' ? use('store', extensions.store, redraw) : installed;
  const mine = new Map((installed.value ?? []).map((item) => [item.id, item]));
  const list = (entry.value ?? []).filter((item) => !item.core && item.id !== 'start');
  const controls = (item) => {
    const own = mine.get(item.id);
    if (working.has(item.id)) return html`<span>Busy</span>`;
    if (!own)
      return item.needs
        ? html`<span>Needs openclient ${item.needs}</span>`
        : html`<button class="solid" data-install="${item.id}">Install</button>`;
    return html`${!own.builtIn && html`<button class="link" data-remove="${item.id}">Remove</button>`}<input
        type="checkbox"
        class="switch"
        aria-label="${item.name}"
        data-enable="${item.id}"
        ${own.enabled !== false && 'checked'}
      />`;
  };
  const page = el(
    html`<section class="page" data-keep="page">
      <header>
        <div class="seg">
          ${['Installed', 'Store'].map((name) => html`<button data-shelf="${name}" aria-pressed="${S.shelf === name}">${name}</button>`)}
        </div>
        <div class="links">
          <button class="link" data-from="link">From a link</button
          ><label class="link">From a file<input type="file" multiple hidden /></label
          ><button class="link" data-from="update">${working.has('update') ? 'Updating' : 'Update all'}</button>
        </div>
      </header>
      ${S.note && html`<p class="note" role="alert">${S.note}</p>`}${
        waiting(entry) ??
        html`<div class="shelf">
          ${list.map(
            (item) =>
              html`<article>
                ${item.icon ? html`<img src="${item.icon}" alt="" />` : html`<span></span>`}
                <div>
                  <h3>${item.name}<small>${item.version}</small></h3>
                  <p>${item.description}</p>
                </div>
                ${controls(item)}
              </article>`,
          )}
        </div>`
      }
    </section>`,
  );
  on(page, '[data-shelf]', (button) => {
    S.shelf = button.dataset.shelf;
    retry('installed', 'store');
    redraw();
  });
  on(page, '[data-install]', ({ dataset }) =>
    change(dataset.install, () => extensions.install(dataset.install), redraw),
  );
  on(page, '[data-remove]', ({ dataset }) => change(dataset.remove, () => extensions.remove(dataset.remove), redraw));
  on(page, '[data-enable]', ({ dataset, checked }) =>
    change(dataset.enable, () => extensions.enable(dataset.enable, checked), redraw),
  );
  on(page, '[data-from=update]', () => change('update', extensions.update, redraw));
  on(page, '[data-from=link]', async () => {
    const address = await act.askLine('From a link', 'https://');
    if (address) change('link', () => extensions.add(address), redraw);
  });
  page.querySelector('[type=file]').onchange = async ({ target }) => {
    const files = await Promise.all([...target.files].map(readFile));
    if (files.length) change('file', () => extensions.addFiles(files), redraw);
  };
  return page;
}

function settings(redraw) {
  use('versions', loadVersions, redraw);
  const { settings: values } = kept;
  const row = (label, control) => html`<div class="row"><span>${label}</span>${control}</div>`;
  const line = (label, key) =>
    row(
      label,
      html`<input
          class="field"
          data-set="${key}"
          value="${values[key]}"
          placeholder="${USUAL[key] ?? DEFAULTS[key]}"
          aria-label="${label}"
          spellcheck="false"
        /><button class="link" data-reset="${key}">Default</button>`,
    );
  const toggle = (label, key) =>
    row(
      label,
      html`<input
        type="checkbox"
        class="switch"
        data-toggle="${key}"
        aria-label="${label}"
        ${values[key] && 'checked'}
      />`,
    );
  const clear = (label, key) =>
    row(label, html`<button class="link" data-clear="${key}">${working.has(key) ? 'Busy' : 'Clear'}</button>`);
  const archived = kept.accounts.filter((account) => account.archived);
  const page = el(
    html`<section class="page settings" data-keep="page">
      ${S.note && html`<p class="note" role="alert">${S.note}</p>`}
      <h2>openclient</h2>
      ${line('openclient', 'openclient')}
      ${row(
        'Version',
        html`<select class="field" data-set="version" aria-label="Version">
          ${versionOptions(values.version)}
        </select>`,
      )}
      ${line('Gamedata', 'gamedata')}${line('Hotel host', 'host')}${clear('Cache', 'cache')}${clear('Storage', 'storage')}
      <h2>Launcher</h2>
      ${toggle('Reopen tabs at start', 'reopen')}${toggle('Mute tabs in the background', 'mute')}
      ${
        archived.length > 0 &&
        html`<h2>Archived</h2>
          ${archived.map((account) => row(`${labelOf(account)}, ${hotelOf(account).name}`, html`<span class="links"><button class="link" data-delete="${account.id}">Delete</button><button class="link" data-back="${account.id}">Restore</button></span>`))}`
      }
    </section>`,
  );
  const set = (key, value) => {
    values[key] = value;
    save();
    if (key !== 'openclient') return;
    leave();
    for (const each of ['installed', 'store']) loaded.delete(each);
  };
  page.querySelectorAll('[data-set]').forEach((field) => {
    field.onchange = () => {
      const value = field.value.trim();
      if (field.dataset.set === 'openclient' && !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(value))
        field.value = values.openclient;
      else set(field.dataset.set, value);
    };
  });
  on(page, '[data-reset]', ({ dataset }) => {
    set(dataset.reset, DEFAULTS[dataset.reset]);
    redraw();
  });
  page.querySelectorAll('[data-toggle]').forEach(
    (field) =>
      (field.onchange = () => {
        set(field.dataset.toggle, field.checked);
        act.quiet();
      }),
  );
  on(page, '[data-clear]', ({ dataset }) => {
    loaded.delete('installed');
    work(dataset.clear, dataset.clear === 'cache' ? clearCache : clearStorage, redraw);
  });
  const account = (id) => kept.accounts.find((each) => each.id === id);
  on(page, '[data-back]', ({ dataset }) => {
    account(dataset.back).archived = false;
    save();
    redraw();
  });
  on(page, '[data-delete]', ({ dataset }) => act.remove(account(dataset.delete)));
  return page;
}

export const PAGES = { community: news, extensions: shelf, settings };
