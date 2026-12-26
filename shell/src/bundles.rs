//! app/ is a folder of files with a signed list. One is built into the program; a newer one is fetched next to it and
//! used from the next start. A version that does not come up is left out, and the one before it is used again.
use std::{
    borrow::Cow,
    env, fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::Duration,
};

use ed25519_dalek::VerifyingKey;
use include_dir::{include_dir, Dir};
use serde_json::Value;
use tauri::http::{Response, StatusCode};

use crate::{
    signed::{self, List},
    store, web,
};

static BUILT_IN: Dir = include_dir!("$CARGO_MANIFEST_DIR/../app");
const ADDRESS: &str = "https://habbolab.github.io/launcher/app/";
const PATIENCE: Duration = Duration::from_secs(20);
const POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
    img-src 'self' https: data:; font-src 'self'; connect-src ipc: http://ipc.localhost; \
    form-action 'none'; base-uri 'none'";

/// What app/ can call. The number goes up when app/ needs something new of the shell.
pub fn api() -> u32 {
    include_str!("../api").trim().parse().expect("shell/api is a number")
}

pub struct Bundles {
    folder: PathBuf,
    /// The app/ of a program that is being worked on, instead of the one built in.
    near: Option<PathBuf>,
    address: Option<String>,
    key: VerifyingKey,
    patience: Duration,
    /// The fetched version that is shown, or none for the one that came with the program.
    current: Mutex<Option<u64>>,
    starts: AtomicU64,
    up: AtomicU64,
}

impl Bundles {
    pub fn new(folder: PathBuf) -> Self {
        let mut bundles = Self {
            folder,
            near: None,
            address: Some(ADDRESS.into()),
            key: signed::key(include_str!("../app.pub")).expect("app.pub is a key"),
            patience: PATIENCE,
            current: Mutex::new(None),
            starts: AtomicU64::new(0),
            up: AtomicU64::new(0),
        };
        if cfg!(debug_assertions) {
            let near = Path::new(env!("CARGO_MANIFEST_DIR")).join("../app");
            bundles.near = Some(env::var_os("LAUNCHER_DIR").map_or(near, PathBuf::from));
            bundles.address = env::var("LAUNCHER_APP").ok();
            if let Some(key) = env::var("LAUNCHER_KEY").ok().and_then(|text| signed::key(&text)) {
                bundles.key = key;
                bundles.patience = Duration::from_secs(3);
            }
        }
        bundles.pick();
        bundles
    }

    fn bad(&self) -> Vec<u64> {
        store::read(&self.folder.join("bad.json")).unwrap_or_default()
    }

    fn path(&self, version: u64) -> PathBuf {
        self.folder.join(version.to_string())
    }

    fn fetched(&self) -> Vec<u64> {
        let entries = fs::read_dir(&self.folder).into_iter().flatten().flatten();
        entries.filter_map(|entry| entry.file_name().to_str()?.parse().ok()).collect()
    }

    fn came_with(&self, name: &str) -> Option<Cow<'static, [u8]>> {
        match &self.near {
            Some(folder) => fs::read(folder.join(name)).ok().map(Cow::Owned),
            None => BUILT_IN.get_file(name).map(|file| Cow::Borrowed(file.contents())),
        }
    }

    fn version(&self) -> u64 {
        let first = || {
            let list: Value = serde_json::from_slice(&self.came_with("app.json")?).ok()?;
            list["version"].as_u64()
        };
        self.current.lock().unwrap().or_else(first).unwrap_or(0)
    }

    fn open(&self, version: u64) -> Result<List, String> {
        let read = |name: &str| fs::read(self.path(version).join(name)).map_err(|error| error.to_string());
        let list = signed::list(&read("app.json")?, &read("app.sig")?, &self.key)?;
        for name in list.files.keys() {
            list.check(name, &read(name)?)?;
        }
        Ok(list)
    }

    /// Takes the newest version that is whole, signed and made for this program.
    fn pick(&self) {
        *self.current.lock().unwrap() = None;
        if self.address.is_none() {
            return;
        }
        let (bad, first) = (self.bad(), self.version());
        let mut found = self.fetched();
        found.retain(|version| *version > first && !bad.contains(version));
        found.sort_unstable();
        while let Some(version) = found.pop() {
            match self.open(version) {
                Ok(list) if list.version == version && list.api <= api() => {
                    *self.current.lock().unwrap() = Some(version);
                    return;
                }
                Ok(_) => {}
                Err(_) => drop(fs::remove_dir_all(self.path(version))),
            }
        }
    }

    pub fn serve(&self, path: &str) -> Response<Cow<'static, [u8]>> {
        let name = path.trim_start_matches('/');
        let data = signed::is_file(name).then(|| match *self.current.lock().unwrap() {
            Some(version) => fs::read(self.path(version).join(name)).ok().map(Cow::Owned),
            None => self.came_with(name),
        });
        let Some(data) = data.flatten() else {
            let missing = Response::builder().status(StatusCode::NOT_FOUND);
            return missing.body(Cow::Borrowed(&[][..])).unwrap();
        };
        let kind = match name.rsplit('.').next() {
            Some("html") => "text/html; charset=utf-8",
            Some("js") => "text/javascript; charset=utf-8",
            Some("css") => "text/css; charset=utf-8",
            Some("png") => "image/png",
            Some("woff2") => "font/woff2",
            _ => "application/octet-stream",
        };
        let answer = Response::builder().header("content-type", kind).header("cache-control", "no-store");
        answer.header("content-security-policy", POLICY).body(data).unwrap()
    }

    /// Waits for the app to say that it is up. When it does not, the version before it is picked and `reload` called.
    pub async fn watch(&self, reload: impl Fn()) {
        let start = self.starts.fetch_add(1, Ordering::SeqCst) + 1;
        tokio::time::sleep(self.patience).await;
        let shown = *self.current.lock().unwrap();
        let (Some(version), true) = (shown, self.up.load(Ordering::SeqCst) < start) else { return };
        let mut bad = self.bad();
        bad.push(version);
        let _ = store::write(&self.folder.join("bad.json"), &bad);
        self.pick();
        reload();
    }

    /// The app is up, so what came before it can go.
    pub fn confirm(&self) {
        self.up.store(self.starts.load(Ordering::SeqCst), Ordering::SeqCst);
        let (bad, now) = (self.bad(), self.version());
        for version in self.fetched() {
            if version < now || bad.contains(&version) {
                let _ = fs::remove_dir_all(self.path(version));
            }
        }
    }

    /// Fetches the published version when it is newer. It is used from the next start.
    pub async fn update(&self) -> Result<(), String> {
        let Some(address) = &self.address else { return Ok(()) };
        let get = |name: String| async move { web::file(&format!("{address}{name}")).await };
        let (text, signature) = (get("app.json".into()).await?, get("app.sig".into()).await?);
        let list = signed::list(&text, &signature, &self.key)?;
        let target = self.path(list.version);
        if list.version <= self.version() || list.api > api() || self.bad().contains(&list.version) || target.exists() {
            return Ok(());
        }
        let fresh = self.folder.join("new");
        let _ = fs::remove_dir_all(&fresh);
        let write = |name: &str, data: &[u8]| {
            let file = fresh.join(name);
            fs::create_dir_all(file.parent().unwrap_or(&fresh))?;
            fs::write(file, data)
        };
        for name in list.files.keys() {
            let data = get(name.clone()).await?;
            list.check(name, &data)?;
            write(name, &data).map_err(|error| error.to_string())?;
        }
        write("app.json", &text)
            .and_then(|()| write("app.sig", &signature))
            .and_then(|()| fs::rename(&fresh, target))
            .map_err(|error| error.to_string())
    }
}
