//! The pages next to the app: sites to log in on, running clients, and unseen ones that ask a site something with the
//! login of a profile. A hidden one keeps running.
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{
    utils::config::BackgroundThrottlingPolicy,
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
    AppHandle, LogicalPosition, LogicalSize, Manager, Url, Webview, WebviewUrl, Window,
};

use crate::{
    platform, tell,
    web::{self, Answer, Request},
};

const TICK: Duration = Duration::from_millis(40);
const LOOK: Duration = Duration::from_millis(700);
const LOADS: Duration = Duration::from_secs(30);
const ANSWERS: Duration = Duration::from_secs(120);
const IDLE: Duration = Duration::from_secs(60);
const KEYS: &str = include_str!("scripts/keys.js");
const CLIENT: &str = include_str!("scripts/client.js");

#[derive(Deserialize)]
pub struct Open {
    id: String,
    profile: String,
    address: Url,
    #[serde(default)]
    top: f64,
    /// For a client: the globals its page finds when it runs. They are there once, so a page that loads again is over.
    seed: Option<Value>,
}

struct Tab {
    view: Webview,
    profile: String,
    top: f64,
    client: bool,
    loaded: Arc<AtomicBool>,
    opened: Instant,
    seen: (String, Vec<String>),
}

struct Helper {
    view: Webview,
    used: Instant,
}

pub struct Tabs {
    app: AppHandle,
    window: Window,
    data: PathBuf,
    agent: Option<String>,
    count: AtomicU64,
    shown: Mutex<Option<String>>,
    tabs: Mutex<HashMap<String, Tab>>,
    helpers: tokio::sync::Mutex<HashMap<(String, String), Helper>>,
}

fn is_page(address: &Url) -> bool {
    matches!(address.scheme(), "http" | "https" | "about" | "blob" | "data")
}

fn is_profile(name: &str) -> bool {
    (1..=64).contains(&name.len())
        && name.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
}

impl Tabs {
    pub fn new(window: Window, data: PathBuf, agent: Option<String>) -> Self {
        Self {
            app: window.app_handle().clone(),
            window,
            data,
            agent,
            count: AtomicU64::new(0),
            shown: Mutex::default(),
            tabs: Mutex::default(),
            helpers: Default::default(),
        }
    }

    fn label(&self, kind: &str) -> String {
        format!("{kind}-{}", self.count.fetch_add(1, Ordering::Relaxed))
    }

    /// A page with the cookies and storage of a profile, that no other profile sees.
    fn page(&self, label: String, profile: &str, address: Url) -> Result<WebviewBuilder<tauri::Wry>, String> {
        if !is_profile(profile) {
            return Err(format!("{profile} is not a profile"));
        }
        let mut page = WebviewBuilder::new(label, WebviewUrl::External(address))
            .background_throttling(BackgroundThrottlingPolicy::Disabled)
            .disable_drag_drop_handler();
        if let Some(agent) = &self.agent {
            page = page.user_agent(agent);
        }
        if cfg!(target_os = "macos") {
            let kind = if cfg!(debug_assertions) { "dev" } else { "profile" };
            let hash = Sha256::digest(format!("{kind} {profile}"));
            page = page.data_store_identifier(*hash.first_chunk::<16>().unwrap());
        } else {
            page = page.data_directory(self.data.join("profiles").join(profile));
        }
        if cfg!(windows) {
            page = page.additional_browser_args(
                "--disable-features=msWebOOUI,msPdfOOUI --autoplay-policy=no-user-gesture-required \
                 --disable-background-timer-throttling --disable-renderer-backgrounding \
                 --disable-backgrounding-occluded-windows",
            );
        }
        Ok(page)
    }

    fn add(&self, page: WebviewBuilder<tauri::Wry>, top: f64) -> Result<Webview, String> {
        let add = || {
            let (position, size) = self.size(top)?;
            let view = self.window.add_child(page, position, size)?;
            platform::add(&view, top)?;
            platform::stay_awake(&view);
            Ok(view)
        };
        add().map_err(|error: tauri::Error| error.to_string())
    }

    fn size(&self, top: f64) -> tauri::Result<(LogicalPosition<f64>, LogicalSize<f64>)> {
        let size = self.window.inner_size()?.to_logical::<f64>(self.window.scale_factor()?);
        Ok((LogicalPosition::new(0.0, top), LogicalSize::new(size.width, (size.height - top).max(1.0))))
    }

    pub fn open(&self, options: Open) -> Result<(), String> {
        let Open { id, profile, address, top, seed } = options;
        if !matches!(address.scheme(), "http" | "https") {
            return Err(format!("{address} is not a web address"));
        }
        self.close(&id);
        let label = self.label("tab");
        let loaded = Arc::new(AtomicBool::new(false));
        let mut page = self.page(label, &profile, address.clone())?.initialization_script(KEYS);
        let client = seed.is_some();
        if let Some(seed) = seed {
            let seed = json!({ "origin": address.origin().ascii_serialization(), "globals": seed["globals"] });
            page = page.initialization_script(CLIENT.replace("SEED", &seed.to_string()));
        }

        let (app, name) = (self.app.clone(), id.clone());
        page = page.on_navigation(move |to| {
            if !is_page(to) {
                tell(&app, "link", json!({ "id": name, "address": to }));
            }
            is_page(to)
        });
        let (app, name) = (self.app.clone(), id.clone());
        page = page.on_new_window(move |to, _| {
            if !is_page(&to) {
                tell(&app, "link", json!({ "id": name, "address": to }));
            } else if client {
                tell(&app, "external", json!({ "id": name, "address": to }));
            } else {
                return NewWindowResponse::Allow;
            }
            NewWindowResponse::Deny
        });
        let (app, name, done, home) = (self.app.clone(), id.clone(), loaded.clone(), address.origin());
        page = page.on_page_load(move |_, load| {
            let left = client && load.url().origin() != home;
            match load.event() {
                PageLoadEvent::Started if left || (client && done.load(Ordering::Relaxed)) => {
                    tell(&app, "lost", json!({ "id": name }));
                }
                PageLoadEvent::Started => {}
                PageLoadEvent::Finished => done.store(true, Ordering::Relaxed),
            }
        });

        let view = self.add(page, top)?;
        let tab = Tab { view, profile, top, client, loaded, opened: Instant::now(), seen: Default::default() };
        self.tabs.lock().unwrap().insert(id, tab);
        Ok(())
    }

    fn view(&self, id: &str) -> Result<Webview, String> {
        let tabs = self.tabs.lock().unwrap();
        tabs.get(id).map(|tab| tab.view.clone()).ok_or(format!("there is no tab {id}"))
    }

    /// The tab a page is in, when it is still there.
    pub fn id_of(&self, label: &str) -> Option<String> {
        let tabs = self.tabs.lock().unwrap();
        tabs.iter().find(|(_, tab)| tab.view.label() == label).map(|(id, _)| id.clone())
    }

    pub fn show(&self, id: Option<String>) -> Result<(), String> {
        let views: Vec<_> = {
            let tabs = self.tabs.lock().unwrap();
            tabs.iter().map(|(name, tab)| (Some(name) == id.as_ref(), tab.view.clone())).collect()
        };
        for (shown, view) in &views {
            let _ = platform::show(view, *shown);
        }
        let front = views.into_iter().find(|(shown, _)| *shown).map(|(_, view)| view);
        let front = front.or_else(|| self.app.get_webview("home"));
        *self.shown.lock().unwrap() = id;
        front.map_or(Ok(()), |view| view.set_focus()).map_err(|error| error.to_string())
    }

    /// A tab leaves the first `top` pixels to the app. Hidden ones have their size too, for what they place by it.
    pub fn layout(&self) {
        if cfg!(target_os = "linux") {
            return;
        }
        let views: Vec<_> = self.tabs.lock().unwrap().values().map(|tab| (tab.view.clone(), tab.top)).collect();
        for (view, top) in self.app.get_webview("home").map(|view| (view, 0.0)).into_iter().chain(views) {
            if let Ok((position, size)) = self.size(top) {
                let _ = view.set_position(position).and_then(|()| view.set_size(size));
            }
        }
    }

    pub fn close(&self, id: &str) {
        if let Some(tab) = self.tabs.lock().unwrap().remove(id) {
            let _ = tab.view.close();
        }
    }

    pub fn go(&self, id: &str, to: &str) -> Result<(), String> {
        let view = self.view(id)?;
        let done = match to {
            "back" => view.eval("history.back()"),
            "forward" => view.eval("history.forward()"),
            "reload" => view.reload(),
            _ => match Url::parse(to) {
                Ok(address) if matches!(address.scheme(), "http" | "https") => view.navigate(address),
                _ => return Err(format!("{to} is not a web address")),
            },
        };
        done.map_err(|error| error.to_string())
    }

    pub fn mute(&self, id: &str, muted: bool) -> Result<(), String> {
        platform::mute(&self.view(id)?, muted).map_err(|error| error.to_string())
    }

    /// Runs code in a client, to use what the page itself offers.
    pub async fn evaluate(&self, id: &str, code: &str) -> Result<Value, String> {
        let view = {
            let tabs = self.tabs.lock().unwrap();
            let tab = tabs.get(id).filter(|tab| tab.client).ok_or(format!("there is no client {id}"))?;
            tab.view.clone()
        };
        self.run(&view, code, ANSWERS).await
    }

    /// The value of an expression in a page. A promise is waited for: its outcome is put aside in the page, and asked
    /// for until it is there. A page that went away has forgotten it.
    async fn run(&self, view: &Webview, code: &str, wait: Duration) -> Result<Value, String> {
        let key = format!("__asked{}", self.count.fetch_add(1, Ordering::Relaxed));
        let start = format!(
            "globalThis.{key} = ''; (async () => ({code}))().then((value) => ({{ value }}), (error) => ({{ error: String(error?.message ?? error) }}))\
             .then((outcome) => (globalThis.{key} = JSON.stringify(outcome))); 0"
        );
        view.eval(start).map_err(|error| error.to_string())?;
        let until = Instant::now() + wait;
        while Instant::now() < until {
            tokio::time::sleep(TICK).await;
            let (sender, receiver) = tokio::sync::oneshot::channel();
            let sender = Mutex::new(Some(sender));
            let take = format!("globalThis.{key} ?? 'gone'");
            view.eval_with_callback(take, move |answer| {
                if let Some(sender) = sender.lock().unwrap().take() {
                    let _ = sender.send(answer);
                }
            })
            .map_err(|error| error.to_string())?;
            let Ok(Ok(answer)) = tokio::time::timeout(LOADS, receiver).await else { break };
            let outcome: String = serde_json::from_str(&answer).unwrap_or_default();
            if outcome == "gone" {
                return Err("the page went away".into());
            }
            if !outcome.is_empty() {
                let _ = view.eval(format!("delete globalThis.{key}"));
                let mut outcome: Value = serde_json::from_str(&outcome).map_err(|error| error.to_string())?;
                return match outcome["error"].as_str() {
                    Some(error) => Err(error.into()),
                    None => Ok(outcome["value"].take()),
                };
            }
        }
        Err("the page does not answer".into())
    }

    /// An unseen page of a site, in a profile. It is made at the first question, and goes when there are no more.
    async fn helper(&self, profile: &str, address: &Url) -> Result<Webview, String> {
        let origin = address.origin().ascii_serialization();
        let mut helpers = self.helpers.lock().await;
        if let Some(helper) = helpers.get_mut(&(profile.into(), origin.clone())) {
            helper.used = Instant::now();
            return Ok(helper.view.clone());
        }
        let loaded = Arc::new(AtomicBool::new(false));
        let done = loaded.clone();
        let quiet = address.join("/robots.txt").map_err(|error| error.to_string())?;
        // A page does not say that it could not load, so somebody else tries the address as well.
        let reached = web::reach(quiet.to_string());
        tokio::pin!(reached);
        let mut trying = true;
        let page = self.page(self.label("helper"), profile, quiet)?.on_page_load(move |_, load| {
            done.fetch_or(matches!(load.event(), PageLoadEvent::Finished), Ordering::Relaxed);
        });
        let view = self.add(page, 0.0)?;
        let until = Instant::now() + LOADS;
        while trying || !loaded.load(Ordering::Relaxed) {
            let problem = tokio::select! {
                result = &mut reached, if trying => {
                    trying = false;
                    result.err()
                }
                () = tokio::time::sleep(TICK) => (Instant::now() > until).then(|| "The website does not answer".into()),
            };
            if let Some(problem) = problem {
                let _ = view.close();
                return Err(problem);
            }
        }
        helpers.insert((profile.into(), origin), Helper { view: view.clone(), used: Instant::now() });
        Ok(view)
    }

    /// A request with the login of a profile, made by a page of the site itself.
    pub async fn request(&self, profile: &str, request: Request) -> Result<Answer, String> {
        let address = Url::parse(&request.address).map_err(|error| error.to_string())?;
        if address.scheme() != "https" && !cfg!(debug_assertions) {
            return Err("only https".into());
        }
        let view = self.helper(profile, &address).await?;
        let options = json!({
            "method": request.method,
            "headers": request.headers,
            "referrer": request.referrer,
            "body": request.body,
        });
        let code = format!(
            "fetch({}, {{ ...{options}, credentials: 'include', signal: AbortSignal.timeout(20000) }})\
             .then(async (answer) => ({{ status: answer.status, text: await answer.text() }}))",
            json!(address)
        );
        let answer = self.run(&view, &code, LOADS).await?;
        serde_json::from_value(answer).map_err(|error| error.to_string())
    }

    /// Forgets everything a profile keeps.
    pub async fn clear(&self, profile: &str) -> Result<(), String> {
        let ids: Vec<_> = {
            let tabs = self.tabs.lock().unwrap();
            tabs.iter().filter(|(_, tab)| tab.profile == profile).map(|(id, _)| id.clone()).collect()
        };
        ids.iter().for_each(|id| self.close(id));
        self.helpers.lock().await.retain(|(owner, _), helper| {
            if owner == profile {
                let _ = helper.view.close();
            }
            owner != profile
        });
        let page = self.page(self.label("helper"), profile, Url::parse("about:blank").unwrap())?;
        let view = self.add(page, 0.0)?;
        let cleared = view.clear_all_browsing_data().map_err(|error| error.to_string());
        tokio::time::sleep(Duration::from_secs(1)).await;
        let _ = view.close();
        cleared
    }

    /// Tells where the sites are and when their cookies change, and closes helpers that are done.
    pub async fn look(&self) {
        loop {
            tokio::time::sleep(LOOK).await;
            self.helpers.lock().await.retain(|_, helper| {
                let keep = helper.used.elapsed() < IDLE;
                if !keep {
                    let _ = helper.view.close();
                }
                keep
            });
            let views: Vec<_> = {
                let tabs = self.tabs.lock().unwrap();
                tabs.iter().map(|(id, tab)| (id.clone(), tab.client, tab.view.clone())).collect()
            };
            for (id, client, view) in views {
                let now = if client { Default::default() } else { site(&view) };
                self.compare(&id, view.label(), now);
            }
        }
    }

    fn compare(&self, id: &str, label: &str, now: (String, Vec<String>)) {
        let mut tabs = self.tabs.lock().unwrap();
        let Some(tab) = tabs.get_mut(id).filter(|tab| tab.view.label() == label) else { return };
        if !tab.loaded.load(Ordering::Relaxed) && tab.opened.elapsed() > LOADS {
            tab.loaded.store(true, Ordering::Relaxed);
            tell(&self.app, "tab", json!({ "id": id, "failed": "The page does not load" }));
        }
        let before = std::mem::replace(&mut tab.seen, now);
        if tab.seen.0 != before.0 {
            tell(&self.app, "tab", json!({ "id": id, "address": tab.seen.0 }));
        }
        if tab.seen.1 != before.1 {
            tell(&self.app, "cookies", json!({ "id": id }));
        }
    }
}

fn site(view: &Webview) -> (String, Vec<String>) {
    let Ok(address) = view.url() else { return Default::default() };
    let cookies = view.cookies().unwrap_or_default();
    let mut cookies: Vec<_> = cookies.iter().map(|cookie| format!("{}={}", cookie.name(), cookie.value())).collect();
    cookies.sort_unstable();
    (address.into(), cookies)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_pages_are_opened() {
        let is = |address: &str| is_page(&Url::parse(address).unwrap());
        assert!(is("https://www.habbo.nl/") && is("about:blank") && is("blob:https://a.test/1"));
        assert!(!is("habbo://open") && !is("mailto:a@b.test") && !is("file:///etc/passwd") && !is("launcher://app/"));
    }

    #[test]
    fn a_profile_is_a_plain_name() {
        assert!(is_profile("a1-b_c"));
        assert!(!is_profile("") && !is_profile("../a") && !is_profile("a b") && !is_profile(&"a".repeat(65)));
    }
}
