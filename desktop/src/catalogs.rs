// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Catalogs of other libraries. It asks only the ones that the reader has added, and the two of `free.rs` when a book is
//! looked for on the internet.
//!
//! The page can not name an address. It names the number of a link that was in an answer of a catalog.
//! A link to another site needs a yes from the reader: the error has `host`, and the page asks again with it in `hosts`.
use crate::commands::Shelf;
use crate::free;
use base64::prelude::{BASE64_STANDARD, Engine};
use maqros_core::{Catalog, Error, Feed, Result, Searching, check_download, fill_template, read_feed, search_template};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use serde::Serialize;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::Url;
use ureq::http::{Response, header};
use ureq::{Agent, Body};

const MAX_PAGE: u64 = 20 * 1024 * 1024;
const MAX_COVER: u64 = 10 * 1024 * 1024;
const MAX_BOOK: u64 = 2 * 1024 * 1024 * 1024;
const MAX_REDIRECTS: usize = 6;
/// A page or a cover as a whole. A book can take longer, there every piece has this time.
const WAIT: Duration = Duration::from_secs(30);
/// Wikisource puts a book together only when it is asked for one, a long novel takes minutes.
const WAIT_BOOK: Duration = Duration::from_secs(240);

#[derive(Clone)]
enum Target {
    Page(Url),
    Search(Url, Searching),
    Cover(Url),
    Book(Url, &'static str),
}

#[derive(Clone)]
struct Link {
    catalog: String,
    target: Target,
}

#[derive(Serialize)]
pub struct Page {
    title: String,
    next: Option<usize>,
    search: Option<usize>,
    entries: Vec<Entry>,
    /// The words that were meant, when nothing was found with the ones that were written.
    meant: Option<String>,
}

#[derive(Serialize)]
struct Entry {
    title: String,
    author: Option<String>,
    summary: Option<String>,
    cover: Option<usize>,
    open: Option<usize>,
    files: Vec<BookFile>,
}

#[derive(Serialize)]
struct BookFile {
    link: usize,
    format: &'static str,
}

#[derive(Serialize)]
pub struct Download {
    number: usize,
    /// For the ending only: "book.epub".
    name: String,
    size: u64,
}

pub struct Catalogs {
    agent: Agent,
    links: Mutex<Vec<Link>>,
    dir: PathBuf,
    downloads: AtomicUsize,
}

fn no_link() -> Error {
    Error::new(404, "this page of the catalog is old, open it again")
}

/// m.example.org and www.example.org are the same site, and so is files.example.org.
fn is_near(site: &str, host: &str) -> bool {
    let site = site.strip_prefix("www.").or_else(|| site.strip_prefix("m.")).unwrap_or(site);
    host == site || host.strip_suffix(site).is_some_and(|before| before.ends_with('.'))
}

/// The password goes only to the place it was written for, or to the same place with a safe connection.
fn has_password(home: &Url, url: &Url) -> bool {
    let safer = url.scheme() == "https" && url.port().is_none() && home.port().is_none() && url.host() == home.host();
    url.origin() == home.origin() || safer
}

/// The address to ask, or an error with the name of the site that the reader has to allow.
fn allow(catalog: &Url, mut url: Url, allowed: &[String]) -> Result<Url> {
    if !["http", "https"].contains(&url.scheme()) {
        return Err(Error::new(400, "the catalog has a wrong link"));
    }
    // a page that came safely must not lead to an open connection
    if catalog.scheme() == "https" && url.scheme() == "http" && url.port().is_none() {
        let _ = url.set_scheme("https");
    }
    let host = url.host_str().unwrap_or_default().to_string();
    let port = url.port_or_known_default();
    // another port is another program, it can be one that listens only for this computer
    let same_port = port == catalog.port_or_known_default() || (url.scheme() == "https" && url.port().is_none());
    let place = if same_port { host.clone() } else { format!("{host}:{}", port.unwrap_or_default()) };
    let near = same_port && catalog.host_str().is_some_and(|site| is_near(site, &host));
    if near || allowed.iter().any(|allowed| is_near(allowed, &place)) {
        return Ok(url);
    }
    Err(Error { fields: [("host".to_string(), place)].into(), ..Error::new(403, "this link leads to another site") })
}

/// "example.org/opds" is enough. A name and a password can stand in the address too.
fn clean_address(text: &str) -> Result<Url> {
    let text = text.trim();
    let text = text.strip_prefix("opds://").unwrap_or(text);
    let text = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let url =
        Url::parse(&text).ok().filter(|url| ["http", "https"].contains(&url.scheme()) && url.host_str().is_some());
    url.ok_or_else(|| Error::field("url", "this is not an address"))
}

const NOT_FOUND: &str = "there is no such site, or there is no internet now";

fn no_answer(error: &ureq::Error) -> Error {
    match error {
        ureq::Error::BodyExceedsLimit(_) => Error::new(413, "the answer of the catalog is too big"),
        ureq::Error::Timeout(_) => Error::new(504, "the catalog does not answer"),
        ureq::Error::HostNotFound => Error::new(502, NOT_FOUND),
        // the system has only this text for it
        error if error.to_string().contains("lookup address") => Error::new(502, NOT_FOUND),
        ureq::Error::Tls(_) | ureq::Error::Rustls(_) => Error::new(502, "the catalog has no safe connection"),
        _ => Error::new(502, "no connection to the catalog"),
    }
}

fn read(answer: Response<Body>, limit: u64) -> Result<Vec<u8>> {
    answer.into_body().into_with_config().limit(limit).read_to_vec().map_err(|error| no_answer(&error))
}

/// One that the reader has added, or one of the free libraries.
pub fn catalog_of(shelf: &Shelf, id: &str) -> Result<Catalog> {
    free::library(id).map_or_else(|| shelf.lock().catalog(id), Ok)
}

impl Catalogs {
    pub fn new(dir: PathBuf) -> Self {
        // books that were not added in the last start
        for old in fs::read_dir(&dir).into_iter().flatten().flatten() {
            drop(fs::remove_file(old.path()));
        }
        let agent = Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(0) // every step is checked here
            .user_agent("Maqros")
            .timeout_connect(Some(Duration::from_secs(15)))
            .timeout_recv_response(Some(WAIT))
            .build();
        Catalogs { agent: agent.into(), links: Mutex::default(), dir, downloads: AtomicUsize::new(0) }
    }

    fn lock(&self) -> MutexGuard<'_, Vec<Link>> {
        self.links.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn link(&self, catalog: &str, number: usize) -> Result<Target> {
        let link = self.lock().get(number).cloned().filter(|link| link.catalog == catalog);
        link.map(|link| link.target).ok_or_else(no_link)
    }

    fn keep(&self, catalog: &Catalog, target: Target) -> usize {
        let mut links = self.lock();
        links.push(Link { catalog: catalog.id.clone(), target });
        links.len() - 1
    }

    /// The answer and the address where it was found, links are relative to it.
    fn ask(&self, catalog: &Catalog, url: Url, hosts: &[String], whole: bool) -> Result<(Response<Body>, Url)> {
        let home = Url::parse(&catalog.url).map_err(|_| no_link())?;
        let mut url = url;
        for _ in 0..MAX_REDIRECTS {
            // a free library is only at its own addresses, there the reader is not asked about others
            let hosts = if free::library(&catalog.id).is_some() { &[] } else { hosts };
            let own = free::sites(catalog).iter().any(|site| url.host_str() == Some(site) && url.scheme() == "https");
            url = if own { url } else { allow(&home, url, hosts)? };
            let mut request = self.agent.get(url.as_str());
            if let Some(user) = catalog.user.as_deref().filter(|_| has_password(&home, &url)) {
                let pair = format!("{user}:{}", catalog.password.as_deref().unwrap_or_default());
                request = request.header(header::AUTHORIZATION, format!("Basic {}", BASE64_STANDARD.encode(pair)));
            }
            let request = request.config();
            let request = if whole {
                request.timeout_global(Some(WAIT))
            } else {
                request.timeout_per_read(Some(if free::is_wikisource(&catalog.id) { WAIT_BOOK } else { WAIT }))
            };
            let answer = request.build().call().map_err(|error| no_answer(&error))?;
            match answer.status().as_u16() {
                200 => return Ok((answer, url)),
                301 | 302 | 303 | 307 | 308 => {
                    let to = answer.headers().get(header::LOCATION).and_then(|to| to.to_str().ok()).unwrap_or_default();
                    url = url.join(to).map_err(|_| Error::new(502, "the catalog has a wrong link"))?;
                }
                401 => return Err(Error::new(401, "this catalog needs a name and a password")),
                404 | 410 => return Err(Error::new(404, "the catalog has no such page")),
                status => return Err(Error::new(502, format!("the catalog answered with error {status}"))),
            }
        }
        Err(Error::new(502, "the catalog has a wrong link"))
    }

    fn feed(&self, catalog: &Catalog, url: Url, hosts: &[String]) -> Result<(Feed, Url)> {
        let (answer, url) = self.ask(catalog, url, hosts, true)?;
        Ok((read_feed(&read(answer, MAX_PAGE)?)?, url))
    }

    /// The catalog as it will be saved.
    pub fn check(
        &self,
        url: &str,
        user: Option<String>,
        password: Option<String>,
        hosts: &[String],
    ) -> Result<Catalog> {
        let mut address = clean_address(url)?;
        let from_address = |text: &str| {
            let text = percent_encoding::percent_decode_str(text).decode_utf8_lossy().into_owned();
            (!text.is_empty()).then_some(text)
        };
        let user = user.filter(|user| !user.is_empty()).or_else(|| from_address(address.username()));
        let password = password.filter(|word| !word.is_empty()).or_else(|| address.password().and_then(from_address));
        let _ = (address.set_username(""), address.set_password(None));
        let mut catalog = Catalog { id: String::new(), title: String::new(), url: address.to_string(), user, password };
        let (feed, found) = self.feed(&catalog, address.clone(), hosts)?;
        catalog.title = feed.title;
        // it has moved. with a password only a move that can have it, see has_password
        if catalog.user.is_none() || has_password(&address, &found) {
            catalog.url = found.to_string();
        }
        Ok(catalog)
    }

    pub fn open(&self, catalog: &Catalog, link: Option<usize>, hosts: &[String]) -> Result<Page> {
        let url = match link {
            None => Url::parse(&catalog.url).map_err(|_| no_link())?,
            Some(number) => match self.link(&catalog.id, number)? {
                Target::Page(url) => url,
                _ => return Err(no_link()),
            },
        };
        let (feed, url) = self.feed(catalog, url, hosts)?;
        Ok(self.page(catalog, feed, &url))
    }

    pub fn search(&self, catalog: &Catalog, link: usize, text: &str, hosts: &[String]) -> Result<Page> {
        let Target::Search(page, searching) = self.link(&catalog.id, link)? else { return Err(no_link()) };
        let wrong = |_| Error::new(502, "the catalog has a wrong link");
        let (template, from) = match searching {
            Searching::Template(template) => (template, page),
            Searching::Description(file) => {
                let found = self
                    .ask(catalog, page.join(&file).map_err(wrong)?, hosts, true)
                    .and_then(|(answer, url)| Ok((read(answer, MAX_PAGE)?, url)))
                    .and_then(|(file, url)| match search_template(&file) {
                        Some(template) => Ok((template, url)),
                        None => Err(Error::new(502, "the search of this catalog does not work")),
                    });
                match found {
                    // the biggest free library names a file that is not there (12.2026), but its search works
                    Err(_) if page.host_str().is_some_and(|host| is_near("gutenberg.org", host)) => {
                        ("/ebooks/search.opds/?query={searchTerms}".to_string(), page)
                    }
                    found => found?,
                }
            }
        };
        let words = utf8_percent_encode(text.trim(), NON_ALPHANUMERIC).to_string();
        let url = from.join(&fill_template(&template, &words)).map_err(wrong)?;
        let (feed, url) = self.feed(catalog, url, hosts)?;
        Ok(self.page(catalog, feed, &url))
    }

    /// Books with these words in one of the free libraries.
    pub fn search_free(&self, library: &str, text: &str) -> Result<Page> {
        let text = text.trim();
        if text.is_empty() || text.chars().count() > 200 {
            return Err(Error::new(400, "write a title or an author"));
        }
        let catalog = free::library(library).ok_or_else(free::unknown)?;
        let get = |url: Url| {
            let (answer, url) = self.ask(&catalog, url, &[], true)?;
            Ok::<_, Error>((read(answer, MAX_PAGE)?, url))
        };
        let url = free::question(library, text, true)?;
        if !free::is_wikisource(library) {
            let (answer, url) = get(url)?;
            return Ok(self.page(&catalog, free::read_gutenberg(read_feed(&answer)?)?, &url));
        }
        let (answer, from) = get(url)?;
        let feed = free::read_pages(library, text, &answer)?;
        if !feed.entries.is_empty() {
            return Ok(self.page(&catalog, feed, &from));
        }
        let meant = get(free::correction(library, text)?).and_then(|(answer, _)| free::read_correction(&answer))?;
        let Some(meant) = meant else { return Ok(self.page(&catalog, feed, &from)) };
        let (answer, from) = get(free::question(library, &meant, true)?)?;
        let feed = free::read_pages(library, &meant, &answer)?;
        Ok(Page { meant: Some(meant), ..self.page(&catalog, feed, &from) })
    }

    fn page(&self, catalog: &Catalog, feed: Feed, from: &Url) -> Page {
        let link = |url: &str, target: fn(Url) -> Target| Some(self.keep(catalog, target(from.join(url).ok()?)));
        let entries = feed.entries.into_iter().map(|entry| Entry {
            title: entry.title,
            author: entry.author,
            summary: entry.summary,
            // a picture inside of the address is only an icon of a list
            cover: entry.cover.filter(|url| !url.starts_with("data:")).and_then(|url| link(&url, Target::Cover)),
            open: entry.open.and_then(|url| link(&url, Target::Page)),
            files: entry
                .files
                .iter()
                .filter_map(|file| {
                    let url = from.join(&file.url).ok()?;
                    Some(BookFile { link: self.keep(catalog, Target::Book(url, file.format)), format: file.format })
                })
                .collect(),
        });
        Page {
            title: feed.title,
            entries: entries.collect(),
            next: feed.next.and_then(|url| link(&url, Target::Page)),
            search: feed.search.map(|search| self.keep(catalog, Target::Search(from.clone(), search))),
            meant: None,
        }
    }

    /// A cover loads by itself, so it never comes from another site.
    pub fn cover(&self, shelf: &Shelf, link: &str) -> Result<(String, Vec<u8>)> {
        let link = link.parse().ok().and_then(|number: usize| self.lock().get(number).cloned()).ok_or_else(no_link)?;
        let Target::Cover(url) = link.target else { return Err(no_link()) };
        let catalog = catalog_of(shelf, &link.catalog)?;
        let (answer, _) = self.ask(&catalog, url, &[], true)?;
        let kind = answer.headers().get(header::CONTENT_TYPE).and_then(|kind| kind.to_str().ok()).unwrap_or_default();
        if !kind.starts_with("image/") {
            return Err(Error::new(404, "no cover"));
        }
        Ok((kind.to_string(), read(answer, MAX_COVER)?))
    }

    pub fn download(&self, catalog: &Catalog, link: usize, hosts: &[String]) -> Result<Download> {
        let Target::Book(url, format) = self.link(&catalog.id, link)? else { return Err(no_link()) };
        let (answer, _) = self.ask(catalog, url, hosts, false)?;
        let number = self.downloads.fetch_add(1, Ordering::Relaxed);
        fs::create_dir_all(&self.dir)?;
        let path = self.dir.join(number.to_string());
        let mut body = answer.into_body().into_with_config().limit(MAX_BOOK).reader();
        let saved = File::create(&path).and_then(|mut file| io::copy(&mut body.by_ref(), &mut file));
        let size = saved.map_err(|error| {
            drop(fs::remove_file(&path)); // half of a book
            Error::new(502, format!("the book did not come: {error}"))
        })?;
        check_download(&path, format).inspect_err(|_| drop(fs::remove_file(&path)))?;
        Ok(Download { number, name: format!("book.{format}"), size })
    }

    pub fn file(&self, number: usize) -> Result<PathBuf> {
        let path = self.dir.join(number.to_string());
        if path.is_file() { Ok(path) } else { Err(Error::new(404, "download the book again")) }
    }
}

#[cfg(test)]
mod tests {
    use super::{allow, clean_address, has_password};
    use tauri::Url;

    fn ask(catalog: &str, url: &str, allowed: &str) -> Result<String, String> {
        let allowed: Vec<_> = allowed.split_whitespace().map(String::from).collect();
        allow(&Url::parse(catalog).unwrap(), Url::parse(url).unwrap(), &allowed)
            .map(String::from)
            .map_err(|error| error.fields.get("host").cloned().unwrap_or(error.message))
    }

    #[test]
    fn another_site_needs_a_yes() {
        let home = "https://www.example.org/opds";
        for (url, answer) in [
            ("https://example.org/a", Ok("https://example.org/a")),
            ("https://files.example.org/a", Ok("https://files.example.org/a")),
            ("http://example.org/a", Ok("https://example.org/a")),
            ("https://badexample.org/a", Err("badexample.org")),
            ("https://example.org.bad.com/a", Err("example.org.bad.com")),
            ("http://127.0.0.1:631/", Err("127.0.0.1:631")),
            ("https://example.org:8443/", Err("example.org:8443")),
            ("file:///etc/passwd", Err("the catalog has a wrong link")),
        ] {
            assert_eq!(ask(home, url, ""), answer.map(String::from).map_err(String::from), "{url}");
        }
        assert!(ask(home, "https://archive.org/a", "archive.org").is_ok());
        assert!(ask(home, "https://ia80.us.archive.org/a", "archive.org").is_ok());
        assert_eq!(ask(home, "https://other.org/a", "archive.org"), Err("other.org".into()));
        assert_eq!(ask(home, "http://127.0.0.1:631/", "127.0.0.1"), Err("127.0.0.1:631".into()));
        // a catalog at home
        assert!(ask("http://192.168.1.5:8080/opds", "http://192.168.1.5:8080/get/1", "").is_ok());
        assert!(ask("http://192.168.1.5:8080/opds", "http://192.168.1.5:631/", "").is_err());
    }

    #[test]
    fn the_password_stays_with_its_catalog() {
        let has = |home, url| has_password(&Url::parse(home).unwrap(), &Url::parse(url).unwrap());
        assert!(has("https://a.org/opds", "https://a.org/x"));
        assert!(has("http://a.org/opds", "https://a.org/x"));
        assert!(!has("https://a.org/opds", "http://a.org/x"));
        assert!(!has("https://a.org/opds", "https://files.a.org/x"));
        assert!(!has("http://a.org:8080/opds", "http://a.org:631/x"));
    }

    #[test]
    fn the_address_of_a_catalog() {
        for (text, url) in [
            (" example.org/opds ", "https://example.org/opds"),
            ("opds://example.org/", "https://example.org/"),
            ("http://localhost:8080/opds", "http://localhost:8080/opds"),
        ] {
            assert_eq!(clean_address(text).unwrap().as_str(), url);
        }
        for text in ["", "file:///etc/passwd", "javascript:alert(1)", "https://"] {
            assert!(clean_address(text).is_err(), "{text}");
        }
    }
}
