// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Big files that the reader downloads once with a button: voices and languages for the translation.
//!
//! The page can not name an address. The lists are in the program, and every file has a known checksum.
use maqros_core::{Error, Result};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::Url;
use ureq::http::header;
use ureq::{Agent, Body};

const MAX_REDIRECTS: usize = 5;

pub struct Remote {
    pub name: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
}

struct Loading {
    number: u64,
    id: &'static str,
    got: u64,
}

#[derive(Default)]
struct State {
    number: u64,
    now: Option<Loading>,
}

pub struct Loads {
    agent: Agent,
    home: &'static str,
    /// Where the home may send us.
    sites: &'static [&'static str],
    /// The tests have their own site.
    test: Option<Url>,
    state: Mutex<State>,
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn is_allowed(url: &Url, sites: &[&str]) -> bool {
    url.scheme() == "https" && url.port().is_none() && url.host_str().is_some_and(|host| sites.contains(&host))
}

/// What is left when the program was closed in the middle of a download.
fn clean(dir: &Path) {
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        match path.extension().and_then(|end| end.to_str()) {
            Some("part") => drop(fs::remove_file(path)),
            Some("new") => drop(fs::remove_dir_all(path)),
            _ => {}
        }
    }
}

impl Loads {
    /// `dir` = where the files go, `test` = the name of the variable with the site of the tests.
    pub fn new(dir: &Path, home: &'static str, sites: &'static [&'static str], test: &str) -> Self {
        clean(dir);
        let agent = Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(0) // every step is checked here
            .user_agent("Maqros")
            .timeout_connect(Some(Duration::from_secs(15)))
            .timeout_recv_response(Some(Duration::from_secs(30)))
            .timeout_global(Some(Duration::from_secs(2 * 60 * 60)))
            .build();
        Loads {
            agent: agent.into(),
            home,
            sites,
            test: std::env::var(test).ok().and_then(|url| Url::parse(&url).ok()),
            state: Mutex::default(),
        }
    }

    /// So many bytes are here already, None = nobody downloads it now.
    pub fn got(&self, id: &str) -> Option<u64> {
        lock(&self.state).now.as_ref().filter(|now| now.id == id).map(|now| now.got)
    }

    /// One download at a time. `work` gets its number, false = the reader changed their mind.
    pub fn run(&self, id: &'static str, work: impl FnOnce(u64) -> Result<bool>) -> Result<bool> {
        let number = {
            let mut state = lock(&self.state);
            if state.now.is_some() {
                return Err(Error::new(409, "another download is not finished yet"));
            }
            state.number += 1;
            state.now = Some(Loading { number: state.number, id, got: 0 });
            state.number
        };
        let done = work(number);
        let mut state = lock(&self.state);
        if state.now.as_ref().is_some_and(|now| now.number == number) {
            state.now = None;
        } else if done.is_err() {
            return Ok(false); // cancelled long ago, a silent site has let us go only now
        }
        done
    }

    pub fn cancel(&self) {
        lock(&self.state).now = None;
    }

    #[cfg(desktop)] // only the downloaded voices ask
    pub fn is_busy(&self) -> bool {
        lock(&self.state).now.is_some()
    }

    /// false = cancelled.
    pub fn step(&self, number: u64, bytes: u64) -> bool {
        let mut state = lock(&self.state);
        let Some(now) = state.now.as_mut().filter(|now| now.number == number) else { return false };
        now.got += bytes;
        true
    }

    fn ask(&self, name: &str) -> Result<Body> {
        let strange = || Error::new(502, "the site has a strange answer");
        let home = self.test.clone().or_else(|| Url::parse(self.home).ok()).ok_or_else(strange)?;
        let mut url = home.join(name).map_err(|_| strange())?;
        for _ in 0..MAX_REDIRECTS {
            if !self.test.as_ref().map_or_else(|| is_allowed(&url, self.sites), |site| site.origin() == url.origin()) {
                return Err(strange());
            }
            let answer = self.agent.get(url.as_str()).call();
            let answer = answer.map_err(|_| Error::new(502, "no connection to the site"))?;
            match answer.status().as_u16() {
                200 => return Ok(answer.into_body()),
                301 | 302 | 303 | 307 | 308 => {
                    let to = answer.headers().get(header::LOCATION).and_then(|to| to.to_str().ok()).unwrap_or_default();
                    url = url.join(to).map_err(|_| strange())?;
                }
                404 | 410 => {
                    return Err(Error::new(
                        502,
                        "the site does not have this file any more, a newer Maqros may know another",
                    ));
                }
                _ => return Err(Error::new(502, "the site does not work now, try later")),
            }
        }
        Err(strange())
    }

    /// false = cancelled.
    pub fn fetch(&self, remote: &Remote, number: u64, to: &Path) -> Result<bool> {
        if let Some(folder) = to.parent() {
            fs::create_dir_all(folder)?;
        }
        let mut body = self.ask(remote.name)?.into_with_config().limit(remote.bytes + 1).reader();
        let mut file = File::create(to)?;
        let mut sum = Sha256::new();
        let mut piece = vec![0; 64 * 1024];
        loop {
            let many = body.read(&mut piece).map_err(|_| Error::new(502, "no connection to the site"))?;
            if !self.step(number, many as u64) {
                return Ok(false);
            }
            if many == 0 {
                break;
            }
            sum.update(&piece[..many]);
            file.write_all(&piece[..many])?;
        }
        file.sync_all()?;
        let sum = sum.finalize().iter().fold(String::new(), |all, byte| format!("{all}{byte:02x}"));
        if sum != remote.sha256 {
            return Err(Error::new(502, "the file came with mistakes, download it again"));
        }
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::is_allowed;
    use tauri::Url;

    #[test]
    fn only_these_sites() {
        let sites = ["github.com", "release-assets.githubusercontent.com"];
        let allowed = |url| is_allowed(&Url::parse(url).unwrap(), &sites);
        assert!(allowed("https://github.com/k2-fsa/a"));
        assert!(allowed("https://release-assets.githubusercontent.com/a?b=c"));
        for url in [
            "http://github.com/",
            "https://github.com:8443/",
            "https://github.com.bad.com/",
            "https://gist.github.com/",
        ] {
            assert!(!allowed(url), "{url}");
        }
    }
}
