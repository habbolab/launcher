use tauri_build::{AppManifest, Attributes};

fn main() {
    println!("cargo:rerun-if-changed=../app");
    let commands = AppManifest::new().commands(&["call", "report"]);
    tauri_build::try_build(Attributes::new().app_manifest(commands)).unwrap();
}
