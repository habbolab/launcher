use std::{fs, io, path::Path};

use serde::{de::DeserializeOwned, Serialize};

/// A file that can not be read is kept next to the new one.
pub fn read<T: DeserializeOwned>(file: &Path) -> Option<T> {
    let text = fs::read(file).ok()?;
    let value = serde_json::from_slice(&text).ok();
    if value.is_none() {
        let _ = fs::rename(file, file.with_extension("json.broken"));
    }
    value
}

pub fn write(file: &Path, value: &impl Serialize) -> io::Result<()> {
    if let Some(folder) = file.parent() {
        fs::create_dir_all(folder)?;
    }
    let fresh = file.with_extension("json.new");
    fs::write(&fresh, serde_json::to_vec(value)?)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&fresh, fs::Permissions::from_mode(0o600))?;
    }
    fs::rename(fresh, file)
}
