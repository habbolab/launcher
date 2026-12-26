//! On a Mac the keys are in the menu, and work in every tab. Elsewhere scripts/keys.js listens in the pages.
use serde_json::json;
use tauri::{
    menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Manager,
};

use crate::{platform, tell};

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, name: &str, key: &str| MenuItem::with_id(app, id, name, true, Some(format!("Cmd+{key}")));
    let line = PredefinedMenuItem::separator(app)?;
    let program = Submenu::with_items(
        app,
        "openclient",
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(AboutMetadata::default()))?,
            &line,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &line,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &line,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let tabs = Submenu::new(app, "Tabs", true)?;
    tabs.append(&item("launcher", "Launcher", "0")?)?;
    for number in 1..=9 {
        tabs.append(&item(&format!("tab {number}"), &format!("Tab {number}"), &number.to_string())?)?;
    }
    tabs.append_items(&[&line, &item("reload", "Reload", "R")?, &item("close", "Close", "W")?])?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::fullscreen(app, None)?],
    )?;
    app.set_menu(Menu::with_items(app, &[&program, &edit, &tabs, &window])?)?;
    app.on_menu_event(|app, event| {
        let window = app.get_window("main").and_then(|window| window.ns_window().ok());
        let popup = event.id() == "close" && window.is_some_and(platform::close_popup);
        if !popup {
            tell(app, "command", json!(event.id().as_ref()));
        }
    });
    Ok(())
}
