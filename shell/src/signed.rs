//! The list of a version of app/: its number, the shell it needs, and the hash of every file, signed with the key of
//! this project.
use std::collections::BTreeMap;

use base64::{engine::general_purpose::STANDARD, Engine};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};

#[derive(Debug, Deserialize)]
pub struct List {
    pub version: u64,
    pub api: u32,
    pub files: BTreeMap<String, String>,
}

/// Reads a public key as `openssl pkey -pubout` writes it: the key is the last 32 bytes.
pub fn key(pem: &str) -> Option<VerifyingKey> {
    let text: String = pem.lines().filter(|line| !line.starts_with("-----")).collect();
    let bytes = STANDARD.decode(text.trim()).ok()?;
    VerifyingKey::from_bytes(bytes.last_chunk::<32>()?).ok()
}

/// Letters, digits, `_` and `-`, with single dots and slashes between them.
pub fn is_file(name: &str) -> bool {
    let plain = |part: &str| {
        !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
    };
    name.split(['.', '/']).all(plain)
}

pub fn list(text: &[u8], signature: &[u8], key: &VerifyingKey) -> Result<List, String> {
    let signature = std::str::from_utf8(signature).ok().and_then(|text| STANDARD.decode(text.trim()).ok());
    let signature = signature.and_then(|bytes| Signature::from_slice(&bytes).ok()).ok_or("there is no signature")?;
    key.verify_strict(text, &signature).map_err(|_| "the app is not signed")?;
    let list: List = serde_json::from_slice(text).map_err(|error| error.to_string())?;
    match list.files.keys().find(|name| !is_file(name)) {
        Some(name) => Err(format!("{name} is not a file name")),
        None => Ok(list),
    }
}

impl List {
    pub fn check(&self, name: &str, data: &[u8]) -> Result<(), String> {
        let hash: String = Sha256::digest(data).iter().map(|byte| format!("{byte:02x}")).collect();
        if self.files.get(name) == Some(&hash) {
            Ok(())
        } else {
            Err(format!("{name} is not the signed one"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    fn signed(text: &str, key: &SigningKey) -> Vec<u8> {
        STANDARD.encode(key.sign(text.as_bytes()).to_bytes()).into_bytes()
    }

    #[test]
    fn a_list_is_read_only_with_the_signature_of_the_project() {
        let ours = SigningKey::from_bytes(&[1; 32]);
        let other = SigningKey::from_bytes(&[2; 32]);
        let hash = "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb";
        let text = format!(r#"{{"version":2,"api":1,"files":{{"a.js":"{hash}"}}}}"#);
        let list = list(text.as_bytes(), &signed(&text, &ours), &ours.verifying_key()).unwrap();
        assert_eq!(list.version, 2);
        assert!(list.check("a.js", b"a").is_ok());
        assert!(list.check("a.js", b"b").is_err());
        assert!(list.check("b.js", b"a").is_err());
        assert!(super::list(text.as_bytes(), &signed(&text, &other), &ours.verifying_key()).is_err());
        assert!(super::list(text.as_bytes(), b"", &ours.verifying_key()).is_err());
    }

    #[test]
    fn file_names_stay_in_their_folder() {
        for name in ["a.js", "fonts/a-b.woff2", "icons/hc_1.png"] {
            assert!(is_file(name), "{name}");
        }
        for name in ["", "../a.js", "/a.js", "a//b", ".a", "a/", "a\\b", "c:a"] {
            assert!(!is_file(name), "{name}");
        }
    }

    #[test]
    fn the_key_of_the_project_can_be_read() {
        assert!(key(include_str!("../app.pub")).is_some());
        assert!(key("nonsense").is_none());
    }
}
