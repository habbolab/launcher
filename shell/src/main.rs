//! The window, and what the app inside it may ask for. Everything about Habbo and openclient is in app/, which is
//! updated on its own: this part should not have to change.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bundles;
#[cfg(target_os = "macos")]
mod menu;
mod platform;
mod signed;
mod store;
mod tabs;
mod web;

use std::{env, path::PathBuf, time::Duration};

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{
    async_runtime,
    utils::{
        config::{BackgroundThrottlingPolicy, Color, LogicalPosition, WindowConfig},
        TitleBarStyle,
    },
    webview::{PageLoadEvent, WebviewBuilder},
    window::WindowBuilder,
    AppHandle, LogicalSize, Manager, State, Url, Webview, WebviewUrl, WindowEvent,
};

use bundles::Bundles;
use tabs::Tabs;

const HOME: &str = "launcher://localhost/index.html";
const INK: Color = Color(11, 11, 11, 255);
const HOURS: Duration = Duration::from_secs(6 * 3600);

#[derive(Clone, Copy, Deserialize, Serialize)]
struct Size {
    width: f64,
    height: f64,
}

impl Size {
    /// Not bigger than the screen, with some room for what else is on it.
    fn within(self, app: &AppHandle) -> Self {
        let Ok(Some(screen)) = app.primary_monitor() else { return self };
        let room = screen.work_area().size.to_logical::<f64>(screen.scale_factor());
        Self { width: self.width.min(room.width), height: self.height.min(room.height - 40.0) }
    }
}

struct Files {
    state: PathBuf,
    window: PathBuf,
}

/// Tells the app that something happened.
pub fn tell(app: &AppHandle, name: &str, detail: Value) {
    if let Some(home) = app.get_webview("home") {
        let _ = home.eval(format!("window.shell.tell({}, {detail})", json!(name)));
    }
}

/// A page says that a key was pressed, or how a login went. Pages are not trusted, so what they say is only passed on.
#[tauri::command]
fn report(app: AppHandle, view: Webview, tabs: State<Tabs>, name: String, detail: String) {
    let short = |text: String, most: usize| text.chars().take(most).collect::<String>();
    let (name, detail) = (short(name, 64), short(detail, 1000));
    if name == "command" {
        tell(&app, "command", json!(detail));
    } else if let Some(id) = tabs.id_of(view.label()) {
        tell(&app, "client", json!({ "id": id, "name": name, "detail": detail }));
    }
}

struct Args(std::vec::IntoIter<Value>);

impl Args {
    fn next<T: DeserializeOwned>(&mut self) -> Result<T, String> {
        serde_json::from_value(self.0.next().unwrap_or(Value::Null)).map_err(|error| error.to_string())
    }
}

/// What the app can call. A profile is a name for a login of its own.
#[tauri::command]
async fn call(app: AppHandle, view: Webview, name: String, args: Vec<Value>) -> Result<Value, String> {
    if view.label() != "home" {
        return Err("not allowed".into());
    }
    let mut args = Args(args.into_iter());
    let (tabs, files) = (app.state::<Tabs>(), app.state::<Files>());
    match name.as_str() {
        "ready" => {
            app.state::<Bundles>().confirm();
            let shell = app.package_info().version.to_string();
            return Ok(json!({ "api": bundles::api(), "shell": shell, "platform": env::consts::OS }));
        }
        "load" => return Ok(store::read(&files.state).unwrap_or(Value::Null)),
        "save" => store::write(&files.state, &args.next::<Value>()?).map_err(|error| error.to_string())?,
        "request" => {
            let (profile, request) = (args.next::<Option<String>>()?, args.next()?);
            let answer = match profile {
                Some(profile) => tabs.request(&profile, request).await?,
                None => web::ask(request).await?,
            };
            return Ok(json!(answer));
        }
        "evaluate" => return tabs.evaluate(&args.next::<String>()?, &args.next::<String>()?).await,
        "open" => tabs.open(args.next()?)?,
        "show" => tabs.show(args.next()?)?,
        "close" => tabs.close(&args.next::<String>()?),
        "go" => tabs.go(&args.next::<String>()?, &args.next::<String>()?)?,
        "mute" => tabs.mute(&args.next::<String>()?, args.next()?)?,
        "clear" => tabs.clear(&args.next::<String>()?).await?,
        "external" => {
            let address: Url = args.next()?;
            if address.scheme() != "https" {
                return Err("only https".into());
            }
            open::that_detached(address.as_str()).map_err(|error| error.to_string())?;
        }
        "window" => {
            let window = view.window();
            let done = match args.next::<String>()?.as_str() {
                "minimize" => window.minimize(),
                "maximize" if window.is_maximized().unwrap_or(false) => window.unmaximize(),
                "maximize" => window.maximize(),
                "close" => window.close(),
                other => return Err(format!("a window can not {other}")),
            };
            done.map_err(|error| error.to_string())?;
        }
        _ => return Err(format!("there is no {name}")),
    }
    Ok(Value::Null)
}

/// Runs without a window anybody sees, for the tests.
fn is_hidden() -> bool {
    cfg!(debug_assertions) && env::var_os("LAUNCHER_HIDDEN").is_some()
}

fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let mut data = app.path().app_data_dir()?;
    if cfg!(debug_assertions) {
        data = env::var_os("LAUNCHER_DATA").map_or(data.join("dev"), PathBuf::from);
    }
    app.manage(Bundles::new(data.join("app")));
    let files = Files { state: data.join("state.json"), window: data.join("window.json") };
    let size = store::read(&files.window).unwrap_or(Size { width: 1280.0, height: 820.0 }).within(app);
    app.manage(files);

    let mac = cfg!(target_os = "macos");
    let config = WindowConfig {
        label: "main".into(),
        title: "openclient".into(),
        width: size.width,
        height: size.height,
        min_width: Some(900.0),
        min_height: Some(600.0),
        center: true,
        background_color: Some(INK),
        visible: !is_hidden(),
        focus: !is_hidden(),
        decorations: mac,
        title_bar_style: TitleBarStyle::Overlay,
        hidden_title: true,
        traffic_light_position: Some(LogicalPosition { x: 16.0, y: 22.0 }),
        ..Default::default()
    };
    let window = WindowBuilder::from_config(app, &config)?.build()?;

    let agent = platform::agent();
    app.manage(Tabs::new(window.clone(), data.clone(), agent.clone()));
    let mut home = WebviewBuilder::new("home", WebviewUrl::CustomProtocol(Url::parse(HOME)?))
        .initialization_script(include_str!("scripts/home.js"))
        .background_color(INK)
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .disable_drag_drop_handler()
        .on_navigation(|to| to.scheme() == "launcher" || to.host_str() == Some("launcher.localhost"))
        .on_page_load(|view, load| {
            if matches!(load.event(), PageLoadEvent::Started) {
                let app = view.app_handle().clone();
                async_runtime::spawn(async move {
                    app.state::<Bundles>().watch(|| drop(view.reload())).await;
                });
            }
        });
    if !mac {
        home = home.initialization_script(include_str!("scripts/keys.js")).data_directory(data.join("home"));
    }
    if let Some(agent) = agent {
        home = home.user_agent(&agent);
    }
    let home =
        window.add_child(home, tauri::LogicalPosition::new(0.0, 0.0), LogicalSize::new(size.width, size.height))?;
    platform::add(&home, 0.0)?;
    platform::show(&home, true)?;
    platform::stay_awake(&home);

    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => handle.state::<Tabs>().layout(),
        WindowEvent::CloseRequested { .. } => {
            let Some(window) = handle.get_window("main") else { return };
            let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else { return };
            let size = size.to_logical::<f64>(scale);
            let _ = store::write(&handle.state::<Files>().window, &Size { width: size.width, height: size.height });
        }
        WindowEvent::Destroyed => handle.exit(0),
        _ => {}
    });
    let handle = app.clone();
    async_runtime::spawn(async move { handle.state::<Tabs>().look().await });
    let handle = app.clone();
    async_runtime::spawn(async move {
        loop {
            // Offline, or nothing published: the version that is here keeps working.
            let _ = handle.state::<Bundles>().update().await;
            tokio::time::sleep(HOURS).await;
        }
    });
    Ok(())
}

fn main() {
    let mut builder = tauri::Builder::default();
    if !cfg!(debug_assertions) {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_window("main") {
                let _ = window.unminimize().and_then(|()| window.set_focus());
            }
        }));
    }
    builder
        .register_uri_scheme_protocol("launcher", |context, request| {
            context.app_handle().state::<Bundles>().serve(request.uri().path())
        })
        .invoke_handler(tauri::generate_handler![call, report])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                if is_hidden() {
                    app.set_activation_policy(tauri::ActivationPolicy::Prohibited);
                }
                menu::build(app.handle())?;
            }
            start(app.handle())
        })
        .run(tauri::generate_context!())
        .expect("the launcher starts");
}
