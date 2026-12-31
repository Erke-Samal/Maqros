// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Is there a newer version? The program reads one small file from the address that was given when
//! it was built, and sends nothing about the reader. Without an address it never asks.
//!
//! { "version": "0.2.0", "changes": { "en": ["…"], "ru": ["…"], "kk": ["…"] },
//!   "page": "https://…", "apk": "https://…",
//!   "platforms": { "linux-x86_64": { "url": "https://…", "signature": "…" } } }
use maqros_core::{Error, Result};
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::time::Duration;
use tauri::Url;
use ureq::Agent;

const MAX_ANSWER: u64 = 256 * 1024;
/// A debug build can ask a site on this computer.
const TEST: bool = cfg!(debug_assertions);

fn setting(name: &str, built: Option<&str>) -> Option<String> {
    let test = if TEST { std::env::var(name).ok() } else { None };
    test.or_else(|| built.map(str::to_string)).filter(|value| !value.is_empty())
}

/// The other half of the key that signs a new version. Only what it signed is installed.
#[cfg(desktop)]
pub fn key() -> String {
    setting("MAQROS_UPDATES_KEY", option_env!("MAQROS_UPDATES_KEY")).unwrap_or_default()
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Way {
    /// The program replaces itself.
    Install,
    /// The reader downloads a file: the package of a phone, or the page with all of them.
    Open,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct News {
    version: String,
    changes: HashMap<String, Vec<String>>,
    way: Way,
    url: Option<String>,
}

#[derive(Deserialize)]
struct Answer {
    version: String,
    #[serde(default)]
    changes: HashMap<String, Vec<String>>,
    page: Option<String>,
    apk: Option<String>,
    #[serde(default)]
    platforms: HashMap<String, Value>,
}

/// `platform` = the name of this computer in the file, when the program can replace itself here.
fn news(answer: &[u8], now: &str, platform: Option<&str>, phone: bool) -> Result<Option<News>> {
    let strange = || Error::new(502, "the site has a strange answer");
    let answer: Answer = serde_json::from_slice(answer).map_err(|_| strange())?;
    let version = Version::parse(&answer.version).map_err(|_| strange())?;
    if Version::parse(now).is_ok_and(|now| version <= now) {
        return Ok(None);
    }
    let install = platform.is_some_and(|name| answer.platforms.contains_key(name));
    let url = if phone { answer.apk.or(answer.page) } else { answer.page };
    Ok(Some(News {
        version: version.to_string(),
        changes: answer.changes,
        way: if install { Way::Install } else { Way::Open },
        url: url.filter(|url| Url::parse(url).is_ok_and(|url| is_safe(&url))),
    }))
}

fn is_safe(url: &Url) -> bool {
    url.scheme() == "https" || (TEST && url.host_str() == Some("127.0.0.1"))
}

/// A package of the system belongs to the system, only an AppImage is a file of the reader.
#[cfg(desktop)]
fn platform() -> Option<String> {
    if cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_none() || key().is_empty() {
        return None;
    }
    tauri_plugin_updater::target()
}

#[cfg(mobile)]
fn platform() -> Option<String> {
    None
}

pub struct Updates {
    agent: Agent,
    address: Option<Url>,
}

impl Updates {
    pub fn new() -> Self {
        let agent = Agent::config_builder()
            .user_agent("Maqros")
            .https_only(!TEST)
            .timeout_global(Some(Duration::from_secs(20)))
            .build();
        let address = setting("MAQROS_UPDATES", option_env!("MAQROS_UPDATES"));
        let address = address.and_then(|url| Url::parse(&url).ok()).filter(is_safe);
        Updates { agent: agent.into(), address }
    }

    pub fn address(&self) -> Option<&Url> {
        self.address.as_ref()
    }

    pub fn look(&self) -> Result<Option<News>> {
        let address = self.address().ok_or_else(|| Error::new(404, "this build does not look for new versions"))?;
        let answer = self.agent.get(address.as_str()).call().map_err(|error| no_answer(&error))?;
        let body = answer.into_body().into_with_config().limit(MAX_ANSWER).read_to_vec();
        let body = body.map_err(|error| no_answer(&error))?;
        news(&body, env!("CARGO_PKG_VERSION"), platform().as_deref(), cfg!(mobile))
    }
}

fn no_answer(error: &ureq::Error) -> Error {
    match error {
        ureq::Error::BodyExceedsLimit(_) => Error::new(413, "the site has a strange answer"),
        ureq::Error::Timeout(_) => Error::new(504, "the site does not answer, try later"),
        ureq::Error::StatusCode(_) => Error::new(502, "the site does not work now, try later"),
        _ => Error::new(502, "no connection to the site"),
    }
}

/// Downloads the new version, checks who signed it, and puts it in the place of this one.
#[cfg(desktop)]
pub async fn install(app: &tauri::AppHandle, address: Url, progress: impl Fn(u8)) -> Result<()> {
    use tauri_plugin_updater::{Error as Failed, UpdaterExt};
    let failed = |error: Failed| match error {
        Failed::Minisign(_)
        | Failed::Base64(_)
        | Failed::SignatureUtf8(_)
        | Failed::MissingSignedVersion
        | Failed::SignedVersionMismatch { .. } => {
            Error::new(400, "the new version is not signed by the author, it was not installed")
        }
        Failed::Reqwest(_) | Failed::Network(_) | Failed::ReleaseNotFound => {
            Error::new(502, "no connection to the site")
        }
        Failed::Io(_) => Error::new(500, "the new version could not be written in the place of this one"),
        error => Error::new(500, error.to_string()),
    };
    let updater = app.updater_builder().configure_client(|client| client.read_timeout(Duration::from_secs(30)));
    let updater = updater.endpoints(vec![address]).and_then(|builder| builder.build());
    let update = updater.map_err(failed)?.check().await.map_err(failed)?;
    let update = update.ok_or_else(|| Error::new(404, "this is the newest version already"))?;
    let (mut done, mut shown) = (0, 0);
    let bytes = update.download(
        |piece, size| {
            done += piece as u64;
            let percent = size.map_or(0, |size| (done * 100 / size.max(1)).min(100) as u8);
            if percent != shown {
                shown = percent;
                progress(percent);
            }
        },
        || {},
    );
    let bytes = bytes.await.map_err(failed)?;
    let installed = tauri::async_runtime::spawn_blocking(move || update.install(bytes)).await;
    installed.map_err(|error| Error::new(500, error.to_string()))?.map_err(failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILE: &str = r#"{ "version": "0.10.0", "changes": { "en": ["Faster"] }, "page": "https://a.b/all",
        "apk": "https://a.b/m.apk", "platforms": { "linux-x86_64": { "url": "https://a.b/m", "signature": "x" } } }"#;

    fn of(file: &str, now: &str, platform: Option<&str>, phone: bool) -> Option<News> {
        news(file.as_bytes(), now, platform, phone).unwrap()
    }

    #[test]
    fn only_a_newer_version_is_news() {
        assert_eq!(of(FILE, "0.10.0", None, false), None);
        assert_eq!(of(FILE, "1.0.0", None, false), None);
        let found = of(FILE, "0.9.0", None, false).unwrap(); // not by letters
        assert_eq!((found.version.as_str(), found.changes["en"][0].as_str()), ("0.10.0", "Faster"));
    }

    #[test]
    fn every_device_gets_its_own_way() {
        let way =
            |platform, phone| of(FILE, "0.1.0", platform, phone).map(|news| (news.way, news.url.unwrap())).unwrap();
        assert_eq!(way(Some("linux-x86_64"), false).0, Way::Install);
        assert_eq!(way(Some("windows-x86_64"), false), (Way::Open, "https://a.b/all".into()));
        assert_eq!(way(None, false), (Way::Open, "https://a.b/all".into()));
        assert_eq!(way(None, true), (Way::Open, "https://a.b/m.apk".into()));
    }

    #[test]
    fn a_strange_file_is_an_error_and_a_strange_link_is_dropped() {
        for file in ["", "<html>", "{}", r#"{"version":"new"}"#] {
            assert_eq!(news(file.as_bytes(), "0.1.0", None, false).unwrap_err().status, 502);
        }
        let file = r#"{"version":"2.0.0","page":"file:///etc/passwd"}"#;
        assert_eq!(of(file, "0.1.0", None, false).unwrap().url, None);
    }
}
