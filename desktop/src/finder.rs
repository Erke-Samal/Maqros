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
const MANY_COVERS: usize = 12;
/// So similar to the question that no other question is needed.
const GOOD: u32 = 75;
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

#[derive(Deserialize)]
struct Printed {
    #[serde(default)]
    entries: Vec<Pictures>,
}

#[derive(Deserialize)]
struct Pictures {
    #[serde(default)]
    covers: Vec<Option<i64>>,
}

fn read_covers(json: &[u8]) -> Vec<u64> {
    let mut numbers: Vec<u64> = Vec::new();
    let entries = serde_json::from_slice::<Printed>(json).map(|printed| printed.entries).unwrap_or_default();
    // the first picture of an edition is its front
    let fronts = entries.into_iter().filter_map(|one| one.covers.into_iter().flatten().find(|number| *number > 0));
    for number in fronts.filter_map(|number| u64::try_from(number).ok()) {
        if numbers.len() < MANY_COVERS && !numbers.contains(&number) {
            numbers.push(number);
        }
    }
    numbers
}

/// The title without what is in brackets, without a subtitle and without the number of a volume or an edition.
fn main_title(title: &str) -> String {
    let mut depth = 0;
    let open: String = title
        .chars()
        .filter(|letter| {
            match letter {
                '(' | '[' | '{' => depth += 1,
                ')' | ']' | '}' => depth = (depth - 1).max(0),
                _ => return depth == 0,
            }
            false
        })
        .collect();
    let short = open.split([':', ';', '|']).next().unwrap_or_default().split(" - ").next().unwrap_or_default();
    let short = short.split(" — ").next().unwrap_or_default().split(". ").next().unwrap_or_default();
    let words: Vec<&str> = short.split_whitespace().collect();
    // "Dune, volume 2" and "Физика 3-е издание" are looked for without the end
    let end = words.iter().position(|word| {
        let word = word.trim_matches(|letter: char| !letter.is_alphanumeric()).to_lowercase();
        ["volume", "vol", "edition", "том", "издание", "изд", "часть"].contains(&word.as_str())
    });
    let is_number = |word: &str| word.starts_with(|letter: char| letter.is_ascii_digit()) && word.len() <= 5;
    let mut words = &words[..end.filter(|end| *end > 0).unwrap_or(words.len())];
    if end.is_some() && words.len() > 1 && words.last().is_some_and(|word| is_number(word)) {
        words = &words[..words.len() - 1];
    }
    words.join(" ").trim_matches([',', '.', '-', '_', ' ']).to_string()
}

/// "Wells, H. G." and "Herbert George Wells" are both Wells, and "Булгаков Михаил Афанасьевич" is Булгаков.
fn surname(author: &str) -> String {
    let first = author.split([';', '&']).next().unwrap_or_default().trim();
    let words = |part: &str| -> Vec<String> {
        let long =
            |word: &&str| word.chars().filter(|letter| letter.is_alphabetic()).count() > 1 && !word.ends_with('.');
        part.split_whitespace().filter(long).map(str::to_string).collect()
    };
    if let Some((before, _)) = first.split_once(',') {
        let before = words(before);
        // "Ivan Petrov, Anna Orlova" are two people, "Petrov, Ivan" is one
        return before.last().cloned().unwrap_or_default();
    }
    let words = words(first);
    let patronymic = words.last().is_some_and(|word| {
        let word = word.to_lowercase();
        ["вич", "вна", "ична", "ұлы", "қызы"].iter().any(|end| word.ends_with(end))
    });
    let one = if patronymic && words.len() == 3 { words.first() } else { words.last() };
    one.cloned().unwrap_or_default()
}

/// From the exact words to fewer of them. The next question is asked only when nothing similar has come.
fn questions(title: &str, author: &str) -> Vec<(String, String)> {
    let (short, name) = (main_title(title), surname(author));
    let short = if short.is_empty() { title.to_string() } else { short };
    let mut questions: Vec<(String, String)> = Vec::new();
    for one in [(title.to_string(), author.to_string()), (short.clone(), name), (short, String::new())] {
        if !questions.contains(&one) {
            questions.push(one);
        }
    }
    questions
}

fn words(text: &str) -> Vec<String> {
    let text = text.to_lowercase().replace('ё', "е");
    text.split(|letter: char| !letter.is_alphanumeric()).filter(|word| !word.is_empty()).map(str::to_string).collect()
}

/// How many of the words are common, of 100. With an author two thirds are the title and the rest is the name.
fn likeness(found: &Found, title: &str, author: &str) -> u32 {
    let common = |one: &str, other: &str| {
        let (one, other) = (words(one), words(other));
        let same = one.iter().filter(|word| other.contains(word)).count() * 200;
        u32::try_from(same / (one.len() + other.len()).max(1)).unwrap_or(0).min(100)
    };
    let titles = common(&found.title, title).max(common(&main_title(&found.title), &main_title(title)) * 9 / 10);
    if author.is_empty() {
        return titles;
    }
    let name = words(&surname(author));
    let known = found.author.as_deref().map(words).unwrap_or_default();
    let is_same = !name.is_empty() && name.iter().all(|word| known.contains(word));
    (titles * 2 + if is_same { 100 } else { 0 }) / 3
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
        let mut found: Vec<Found> = Vec::new();
        for (title, author) in questions(title, author) {
            let words = [("title", title.as_str()), ("author", author.as_str())];
            let words = if author.is_empty() { &words[..1] } else { &words[..] };
            for one in self.search(words)? {
                if found.iter().all(|known| known.work != one.work) {
                    found.push(one);
                }
            }
            if found.iter().any(|one| likeness(one, &title, &author) >= GOOD) {
                break;
            }
        }
        // a book that is certainly the one goes first, and of two such books the one with a cover
        let place = |one: &Found| likeness(one, title, author) * 10 + u32::from(one.cover.is_some()) * 40;
        found.sort_by_key(|one| std::cmp::Reverse(place(one)));
        found.truncate(MANY);
        Ok(found)
    }

    /// Covers of the other editions, the translated and the old ones too.
    pub fn covers(&self, work: &str) -> Result<Vec<u64>> {
        if !is_work(work) {
            return Err(Error::new(400, "nothing is known about this book"));
        }
        Ok(read_covers(&self.ask(self.address(HOME, &format!("{work}/editions.json?limit=100"))?, 30)?))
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
    use super::{
        Found, is_allowed, is_work, likeness, main_title, questions, read_about, read_covers, read_found, surname,
    };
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
    fn long_titles_become_short() {
        for (title, short) in [
            ("The Time Machine: An Invention", "The Time Machine"),
            ("Мастер и Маргарита (сборник) [litres]", "Мастер и Маргарита"),
            ("Dune, volume 2", "Dune"),
            ("Физика 3-е издание", "Физика"),
            ("Fahrenheit 451", "Fahrenheit 451"),
            ("1984", "1984"),
            ("Том Сойер", "Том Сойер"),
        ] {
            assert_eq!(main_title(title), short);
        }
        for (author, name) in [
            ("Wells, H. G.", "Wells"),
            ("Herbert George Wells", "Wells"),
            ("Булгаков Михаил Афанасьевич", "Булгаков"),
            ("М. Булгаков", "Булгаков"),
            ("", ""),
        ] {
            assert_eq!(surname(author), name);
        }
        assert_eq!(questions("Dune", "Herbert").len(), 2);
        assert_eq!(questions("Dune", ""), [("Dune".to_string(), String::new())]);
    }

    #[test]
    fn the_same_book_is_more_alike() {
        let book = |title: &str, author: &str| Found {
            work: "/works/OL1W".into(),
            title: title.into(),
            author: Some(author.into()),
            year: None,
            genres: vec![],
            cover: None,
        };
        let like = |title, author| likeness(&book(title, author), "The Time Machine: An Invention", "Wells, H. G.");
        assert!(like("The Time Machine", "Herbert George Wells") > 75);
        assert!(like("The Time Machine", "Herbert George Wells") > like("The Time Ships", "Stephen Baxter"));
        assert!(like("The Time Machine", "Nobody") < 75);
    }

    #[test]
    fn the_fronts_of_other_editions() {
        let json = br#"{"entries":[{"covers":[-1,7,8]},{},{"covers":[null,9]},{"covers":[7]}]}"#;
        assert_eq!(read_covers(json), [7, 9]);
        assert!(read_covers(b"<html>").is_empty());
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
