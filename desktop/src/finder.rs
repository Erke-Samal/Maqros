// SPDX-License-Identifier: AGPL-3.0-or-later
//! Covers and descriptions from openlibrary.org. Only the title and the author of a book go there,
//! and only after the reader has pressed the button.
//!
//! The page can not name an address: a book is `/works/OL1W` there, and a cover is a number.
use maqros_core::{Error, Result};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::Url;
use ureq::http::header;
use ureq::{Agent, Body};

const HOME: &str = "https://openlibrary.org";
const COVERS: &str = "https://covers.openlibrary.org";
/// The covers themselves lie in the Internet Archive.
const SITES: [&str; 2] = ["openlibrary.org", "archive.org"];
const FIELDS: &str =
    "key,title,author_name,first_publish_year,cover_i,subject,editions,editions.title,editions.cover_i";
const MANY: usize = 8;
const MAX_ANSWER: u64 = 5 * 1024 * 1024;
const MAX_REDIRECTS: usize = 6;
const MAX_GENRES: usize = 5;

#[derive(Serialize, Debug, PartialEq)]
pub struct Found {
    /// The place of its description.
    work: String,
    title: String,
    author: Option<String>,
    year: Option<i64>,
    genres: Vec<String>,
    cover: Option<u64>,
}

#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    docs: Vec<Work>,
}

#[derive(Deserialize)]
struct Work {
    key: String,
    title: String,
    #[serde(default)]
    author_name: Vec<String>,
    first_publish_year: Option<i64>,
    cover_i: Option<i64>,
    #[serde(default)]
    subject: Vec<String>,
    editions: Option<Editions>,
}

#[derive(Deserialize)]
struct Editions {
    #[serde(default)]
    docs: Vec<Edition>,
}

#[derive(Deserialize)]
struct Edition {
    title: Option<String>,
    cover_i: Option<i64>,
}

#[derive(Deserialize)]
struct Description {
    description: Option<Text>,
}

/// It is written there in two ways.
#[derive(Deserialize)]
#[serde(untagged)]
enum Text {
    Plain(String),
    Typed { value: String },
}

/// Marks of the site itself, like "open_syllabus_project" and "nyt:fiction=2011", are not genres.
fn genres(subjects: Vec<String>) -> Vec<String> {
    let real = |name: &String| name.chars().count() <= 40 && !name.contains(['_', ':', '=', '(']);
    let real = |name: &String| real(name) && !name.starts_with("Open Library") && !name.ends_with(" in fiction");
    subjects.into_iter().filter(real).take(MAX_GENRES).collect()
}

fn read_found(json: &[u8]) -> Result<Vec<Found>> {
    let answer: Answer = serde_json::from_slice(json).map_err(|_| Error::new(502, "the site has a strange answer"))?;
    // no cover can be 0 or -1
    let cover = |number: Option<i64>| number.and_then(|number| u64::try_from(number).ok()).filter(|number| *number > 0);
    let found = answer.docs.into_iter().map(|work| {
        // the edition that has the words of the reader, so a translated book has its own title and cover
        let edition = work.editions.and_then(|editions| editions.docs.into_iter().next());
        let (title, own_cover) = edition.map(|edition| (edition.title, edition.cover_i)).unwrap_or_default();
        Found {
            work: work.key,
            title: title.unwrap_or(work.title),
            author: (!work.author_name.is_empty())
                .then(|| work.author_name.into_iter().take(3).collect::<Vec<_>>().join(", ")),
            year: work.first_publish_year.filter(|year| *year > 0),
            genres: genres(work.subject),
            cover: cover(own_cover).or(cover(work.cover_i)),
        }
    });
    Ok(found.collect())
}

/// Sources and links to other sites come after a line.
fn read_about(json: &[u8]) -> Option<String> {
    let text = match serde_json::from_slice::<Description>(json).ok()?.description? {
        Text::Plain(text) | Text::Typed { value: text } => text,
    };
    let text = text.split("\n----").next().unwrap_or_default().split("([source").next().unwrap_or_default().trim();
    (!text.is_empty()).then(|| text.to_string())
}

fn is_work(work: &str) -> bool {
    work.strip_prefix("/works/OL")
        .and_then(|rest| rest.strip_suffix('W'))
        .is_some_and(|number| !number.is_empty() && number.bytes().all(|letter| letter.is_ascii_digit()))
}

fn is_allowed(url: &Url) -> bool {
    let near =
        |host: &str, site: &str| host.strip_suffix(site).is_some_and(|rest| rest.is_empty() || rest.ends_with('.'));
    url.scheme() == "https"
        && url.port().is_none()
        && url.host_str().is_some_and(|host| SITES.iter().any(|site| near(host, site)))
}

fn no_answer(error: &ureq::Error) -> Error {
    match error {
        ureq::Error::BodyExceedsLimit(_) => Error::new(413, "the site has a strange answer"),
        ureq::Error::Timeout(_) => Error::new(504, "the site does not answer, try later"),
        _ => Error::new(502, "no connection to the site"),
    }
}

pub struct Finder {
    agent: Agent,
    /// The tests have their own site.
    test: Option<Url>,
}

impl Finder {
    pub fn new() -> Self {
        let agent = Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(0) // every step is checked here
            .user_agent("Maqros")
            .timeout_connect(Some(Duration::from_secs(15)))
            .build();
        let test = std::env::var("MAQROS_TEST_BOOKS").ok().and_then(|url| Url::parse(&url).ok());
        Finder { agent: agent.into(), test }
    }

    fn address(&self, site: &str, path: &str) -> Result<Url> {
        let site = self.test.as_ref().map_or(site, Url::as_str);
        Url::parse(site).and_then(|url| url.join(path)).map_err(|error| Error::new(500, error.to_string()))
    }

    fn may_ask(&self, url: &Url) -> bool {
        self.test.as_ref().map_or_else(|| is_allowed(url), |test| test.origin() == url.origin())
    }

    fn ask(&self, mut url: Url, wait: u64) -> Result<Vec<u8>> {
        for _ in 0..MAX_REDIRECTS {
            if !self.may_ask(&url) {
                return Err(Error::new(502, "the site has a strange answer"));
            }
            let request = self.agent.get(url.as_str()).config().timeout_global(Some(Duration::from_secs(wait))).build();
            let answer: ureq::http::Response<Body> = request.call().map_err(|error| no_answer(&error))?;
            match answer.status().as_u16() {
                200 => {
                    let body = answer.into_body().into_with_config().limit(MAX_ANSWER).read_to_vec();
                    return body.map_err(|error| no_answer(&error));
                }
                301 | 302 | 303 | 307 | 308 => {
                    let to = answer.headers().get(header::LOCATION).and_then(|to| to.to_str().ok()).unwrap_or_default();
                    url = url.join(to).map_err(|_| Error::new(502, "the site has a strange answer"))?;
                }
                404 => return Err(Error::new(404, "nothing is known about this book")),
                429 => return Err(Error::new(429, "too many questions for the site, try later")),
                _ => return Err(Error::new(502, "the site does not work now, try later")),
            }
        }
        Err(Error::new(502, "the site has a strange answer"))
    }

    fn search(&self, words: &[(&str, &str)]) -> Result<Vec<Found>> {
        let mut url = self.address(HOME, "/search.json")?;
        url.query_pairs_mut().extend_pairs(words).append_pair("limit", &MANY.to_string()).append_pair("fields", FIELDS);
        read_found(&self.ask(url, 30)?)
    }

    pub fn find(&self, title: &str, author: &str) -> Result<Vec<Found>> {
        let (title, author) = (title.trim(), author.trim());
        if title.is_empty() {
            return Err(Error::field("title", "write a title"));
        }
        if author.is_empty() {
            return self.search(&[("title", title)]);
        }
        let exact = self.search(&[("title", title), ("author", author)])?;
        // the name of an author can be written there in other letters
        if exact.is_empty() { self.search(&[("title", title)]) } else { Ok(exact) }
    }

    pub fn about(&self, work: &str) -> Result<Option<String>> {
        if !is_work(work) {
            return Err(Error::new(400, "nothing is known about this book"));
        }
        Ok(read_about(&self.ask(self.address(HOME, &format!("{work}.json"))?, 30)?))
    }

    /// The archive can think for a minute.
    pub fn cover(&self, number: u64) -> Result<Vec<u8>> {
        self.ask(self.address(COVERS, &format!("/b/id/{number}-L.jpg?default=false"))?, 90)
    }
}

#[cfg(test)]
mod tests {
    use super::{Found, is_allowed, is_work, read_about, read_found};
    use tauri::Url;

    #[test]
    fn the_edition_with_the_words_of_the_reader() {
        let json = r#"{"docs":[
            {"key":"/works/OL1W","title":"The Time Machine","author_name":["H. G. Wells"],"first_publish_year":1895,"cover_i":5,
             "subject":["Time travel","open_syllabus_project","nyt:fiction=2011","Scientists in fiction","Fiction"],
             "editions":{"docs":[{"title":"Машина времени","cover_i":7}]}},
            {"key":"/works/OL2W","title":"Other","first_publish_year":0,"cover_i":-1,"editions":{"docs":[]}}]}"#
            .as_bytes();
        let found = read_found(json).unwrap();
        assert_eq!(
            found[0],
            Found {
                work: "/works/OL1W".into(),
                title: "Машина времени".into(),
                author: Some("H. G. Wells".into()),
                year: Some(1895),
                genres: vec!["Time travel".into(), "Fiction".into()],
                cover: Some(7),
            }
        );
        assert_eq!((found[1].year, found[1].cover, found[1].author.as_deref()), (None, None, None));
        assert!(read_found(b"<html>").is_err());
    }

    #[test]
    fn a_description_without_its_sources() {
        for json in [
            r#"{"description":"A traveller.\r\n\n----------\nAlso in: [x](https://a.org)"}"#,
            r#"{"description":{"type":"/type/text","value":"A traveller. ([source][1])"}}"#,
        ] {
            assert_eq!(read_about(json.as_bytes()).as_deref(), Some("A traveller."));
        }
        assert_eq!(read_about(b"{}"), None);
    }

    #[test]
    fn only_these_sites() {
        let allowed = |url| is_allowed(&Url::parse(url).unwrap());
        assert!(allowed("https://covers.openlibrary.org/b/id/1-L.jpg"));
        assert!(allowed("https://ia800505.us.archive.org/view_archive.php?archive=/35"));
        for url in [
            "http://openlibrary.org/",
            "https://notarchive.org/",
            "https://archive.org.bad.com/",
            "https://openlibrary.org:8443/",
        ] {
            assert!(!allowed(url), "{url}");
        }
        assert!(is_work("/works/OL52267W"));
        for work in ["/works/OLW", "/works/OL1W/../../x", "/authors/OL1A", "https://bad.com/works/OL1W"] {
            assert!(!is_work(work), "{work}");
        }
    }
}
