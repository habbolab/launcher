import { join } from 'node:path';
import { WebContentsView } from 'electron';

export function partitionOf(profile) {
  if (!/^[\w-]{1,64}$/.test(profile)) throw new Error(`${profile} is not a profile`);
  return `persist:${profile}`;
}

// The pages next to the app: sites to log in on, and running clients. A hidden one keeps running.
export class Tabs {
  #window;
  #emit;
  #tabs = new Map();
  #shown = null;

  constructor(window, emit) {
    this.#window = window;
    this.#emit = emit;
  }

  // `seed` is for a client: the globals its page finds when it runs. It is given out once, so a page that loads again
  // does not get it.
  open({ id, profile, address, top = 0, seed = null }) {
    if (!/^https?:\/\//.test(address)) throw new Error(`${address} is not a web address`);
    this.close(id);
    const partition = partitionOf(profile);
    const view = new WebContentsView({
      webPreferences: {
        partition,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
        ...(seed ? { preload: join(import.meta.dirname, 'client.cjs') } : {}),
      },
    });
    const tab = { id, view, top, seed, client: Boolean(seed), origin: new URL(address).origin };
    this.#tabs.set(id, tab);
    this.#listen(tab, partition);
    this.#window.contentView.addChildView(view);
    this.layout();
    view.webContents.loadURL(address).catch(() => {});
  }

  #listen(tab, partition) {
    const contents = tab.view.webContents;
    const tell = (extra) =>
      contents.isDestroyed() ||
      this.#emit('tab', {
        id: tab.id,
        address: contents.getURL(),
        title: contents.getTitle(),
        loading: contents.isLoading(),
        back: contents.navigationHistory.canGoBack(),
        forward: contents.navigationHistory.canGoForward(),
        ...extra,
      });
    const leaves = (address) => {
      if (/^(https?|about|blob|data):/.test(address)) return false;
      this.#emit('link', { id: tab.id, address });
      return true;
    };
    for (const name of [
      'did-start-loading',
      'did-stop-loading',
      'did-navigate',
      'did-navigate-in-page',
      'page-title-updated',
    ])
      contents.on(name, () => tell());
    contents.on(
      'did-fail-load',
      (_event, code, reason, _address, main) => main && code !== -3 && tell({ failed: reason }),
    );
    contents.on('render-process-gone', () => this.#emit('lost', { id: tab.id }));
    for (const name of ['will-navigate', 'will-redirect'])
      contents.on(name, (event) => {
        if (!event.isMainFrame) return;
        const away = tab.client && new URL(event.url).origin !== tab.origin;
        if (!leaves(event.url) && !away) return;
        event.preventDefault();
        if (away && name === 'will-redirect') tell({ failed: `${tab.origin} sends on to ${event.url}` });
      });
    contents.setWindowOpenHandler(({ url }) => {
      if (leaves(url)) return { action: 'deny' };
      if (tab.client) return (this.#emit('external', { id: tab.id, address: url }), { action: 'deny' });
      return { action: 'allow', overrideBrowserWindowOptions: { webPreferences: { partition, sandbox: true } } };
    });
    const { session: jar } = contents;
    jar.setPermissionRequestHandler((_contents, wanted, answer) =>
      answer(['fullscreen', 'pointerLock', 'clipboard-sanitized-write'].includes(wanted)),
    );
    if (!tab.client) {
      let timer = null;
      const changed = () => {
        clearTimeout(timer);
        timer = setTimeout(() => this.#emit('cookies', { id: tab.id }), 700);
      };
      jar.cookies.on('changed', changed);
      contents.once('destroyed', () => {
        clearTimeout(timer);
        jar.cookies.off('changed', changed);
      });
    }
  }

  #find(id) {
    const tab = this.#tabs.get(id);
    if (!tab || tab.view.webContents.isDestroyed()) throw new Error(`there is no tab ${id}`);
    return tab;
  }

  #of(contents) {
    return [...this.#tabs.values()].find((tab) => tab.view.webContents === contents);
  }

  seed(contents, origin) {
    const tab = this.#of(contents);
    if (!tab?.client || origin !== tab.origin) return null;
    const { seed } = tab;
    tab.seed = null;
    if (!seed) this.#emit('lost', { id: tab.id });
    return seed;
  }

  report(contents, name, detail) {
    const tab = this.#of(contents);
    if (tab?.client)
      this.#emit('client', {
        id: tab.id,
        name: String(name).slice(0, 64),
        detail: String(detail ?? '').slice(0, 1000),
      });
  }

  show(id) {
    this.#shown = id && this.#find(id).id;
    this.layout();
    (id ? this.#find(id).view : this.#window).webContents.focus();
  }

  // A tab leaves the first `top` pixels to the app. Hidden ones have their size too, for what they place by it.
  layout() {
    const { width, height } = this.#window.getContentBounds();
    for (const { id, view, top } of this.#tabs.values()) {
      view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
      view.setVisible(id === this.#shown);
    }
  }

  close(id) {
    const tab = this.#tabs.get(id);
    if (!tab) return;
    this.#tabs.delete(id);
    if (this.#shown === id) this.#shown = null;
    this.#window.contentView.removeChildView(tab.view);
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  }

  go(id, where) {
    const { webContents: contents } = this.#find(id).view;
    if (where === 'back') contents.navigationHistory.goBack();
    else if (where === 'forward') contents.navigationHistory.goForward();
    else if (where === 'reload') contents.reload();
    else if (/^https?:\/\//.test(where)) contents.loadURL(where).catch(() => {});
  }

  mute(id, muted) {
    this.#find(id).view.webContents.setAudioMuted(muted);
  }

  // Runs code in a client, to use what the page itself offers.
  evaluate(id, code) {
    const tab = this.#find(id);
    if (!tab.client) throw new Error('only a client can be asked');
    return tab.view.webContents.executeJavaScript(code);
  }
}
