// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Covers and descriptions from the sites in `sources.rs`. Only the title and the author of a book go there, and only
//! after the reader has pressed the button.
//!
//! The page can not name an address: it gets a name like "google:F6n4", and what is behind it is remembered here.
use crate::sources::{Book, Source, is_no_cover, smaller};
use maqros_core::{Error, Result};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};
use tauri::Url;
use ureq::http::{Response, header};
use ureq::{Agent, Body};

/// Of one site.
const MANY: usize = 8;
/// So similar to the question that no other question is needed.
const GOOD: u32 = 75;
/// Less than this is another book. The same title with an author written in other letters is 66.
const ALIKE: u32 = 50;
const MAX_ANSWER: u64 = 6 * 1024 * 1024;
const MAX_REDIRECTS: usize = 6;
const MAX_KNOWN: usize = 3000;
/// For one question, in seconds. The archive with the covers of Open Library can think long.
const WAIT: u64 = 9;
const WAIT_COVER: u64 = 40;
/// After it a site that has found nothing is not asked with fewer words.
const PATIENCE: Duration = Duration::from_secs(5);

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    /// The name for the page.
    id: String,
    source: Source,
    title: String,
    author: Option<String>,
    year: Option<i64>,
    language: Option<String>,
    genres: Vec<String>,
    about: Option<String>,
    /// The description has to be asked for.
    has_more: bool,
    has_cover: bool,
    /// How similar to the question, of 100.
    like: u32,
}

struct Known {
    source: Source,
    more: Option<String>,
    cover: Option<(String, String)>,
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

/// How many of the words are the same, of 100.
fn common(one: &str, other: &str) -> u32 {
    let (one, other) = (words(one), words(other));
    let same = one.iter().filter(|word| other.contains(word)).count() * 200;
    u32::try_from(same / (one.len() + other.len()).max(1)).unwrap_or(0).min(100)
}

/// How a name sounds without vowels: "Нұрпейісов" and "Нурпеисов", "Herbert" and "Герберт" are the same.
/// The same letters are in `sameBook.js`.
fn sounds(word: &str) -> String {
    let word = word.replace("ch", "c").replace("ph", "p").replace("sh", "s").replace("th", "t");
    let mut heard = String::new();
    for letter in word.chars() {
        let sound = match letter {
            'г' | 'ғ' | 'к' | 'қ' | 'х' | 'һ' | 'g' | 'h' | 'k' | 'c' | 'q' | 'x' => 'k',
            'с' | 'ш' | 'щ' | 'ж' | 's' => 's',
            'з' | 'z' => 'z',
            'т' | 't' => 't',
            'д' | 'd' => 'd',
            'п' | 'p' => 'p',
            'б' | 'b' => 'b',
            'ф' | 'f' => 'f',
            'л' | 'l' => 'l',
            'м' | 'm' => 'm',
            'н' | 'ң' | 'n' => 'n',
            'р' | 'r' => 'r',
            _ => continue,
        };
        if !heard.ends_with(sound) {
            heard.push(sound);
        }
    }
    heard
}

/// With an author two thirds are the title and the rest is the name.
fn likeness(found: &Book, title: &str, author: &str) -> u32 {
    let titles = common(&found.title, title).max(common(&main_title(&found.title), &main_title(title)) * 9 / 10);
    if author.is_empty() {
        return titles;
    }
    let name = words(&surname(author));
    let known = found.author.as_deref().map(words).unwrap_or_default();
    let is_same = !name.is_empty() && name.iter().all(|word| known.contains(word));
    // in other letters the name can only add to the right title
    let is_heard = || {
        let heard: Vec<String> = known.iter().map(|word| sounds(word)).filter(|name| name.len() > 2).collect();
        titles >= 90 && words(author).iter().any(|word| heard.contains(&sounds(word)))
    };
    (titles * 2
        + if is_same {
            100
        } else if is_heard() {
            80
        } else {
            0
        })
        / 3
}

fn no_answer(error: &ureq::Error) -> Error {
    match error {
        ureq::Error::BodyExceedsLimit(_) => strange(),
        ureq::Error::Timeout(_) => Error::new(504, "the site does not answer, try later"),
        _ => Error::new(502, "no connection to the site"),
    }
}

fn strange() -> Error {
    Error::new(502, "the site has a strange answer")
}

fn unknown() -> Error {
    Error::new(404, "nothing is known about this book")
}

pub struct Finder {
    agent: Agent,
    /// What the page has seen. Its names lead only to what a site has said.
    known: Mutex<HashMap<String, Known>>,
    /// The tests have their own site.
    test: Option<Url>,
}

impl Finder {
    pub fn new() -> Self {
        let agent = Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(0) // every step is checked here
            .user_agent("Maqros")
            .timeout_connect(Some(Duration::from_secs(6)))
            .build();
        let test = std::env::var("MAQROS_TEST_BOOKS").ok().and_then(|url| Url::parse(&url).ok());
        Finder { agent: agent.into(), known: Mutex::default(), test }
    }

    /// In a test every site is the same one.
    fn address(&self, address: &str) -> Result<Url> {
        let mut url = Url::parse(address).map_err(|_| strange())?;
        if let Some(test) = &self.test {
            let place = format!("{}?{}", url.path(), url.query().unwrap_or_default());
            url = test.join(&place).map_err(|_| strange())?;
        }
        Ok(url)
    }

    fn may_ask(&self, source: Source, url: &Url) -> bool {
        self.test.as_ref().map_or_else(|| source.allows(url), |test| test.origin() == url.origin())
    }

    fn ask(&self, source: Source, mut url: Url, body: Option<&str>, wait: u64) -> Result<Vec<u8>> {
        for _ in 0..MAX_REDIRECTS {
            if !self.may_ask(source, &url) {
                return Err(strange());
            }
            let wait = Some(Duration::from_secs(wait));
            let answer = match body {
                Some(body) => {
                    let request = self.agent.post(url.as_str()).header(header::CONTENT_TYPE, "application/json");
                    request.config().timeout_global(wait).build().send(body)
                }
                None => self.agent.get(url.as_str()).config().timeout_global(wait).build().call(),
            };
            let answer: Response<Body> = answer.map_err(|error| no_answer(&error))?;
            match answer.status().as_u16() {
                200 => {
                    let body = answer.into_body().into_with_config().limit(MAX_ANSWER).read_to_vec();
                    return body.map_err(|error| no_answer(&error));
                }
                301 | 302 | 303 | 307 | 308 => {
                    let to = answer.headers().get(header::LOCATION).and_then(|to| to.to_str().ok()).unwrap_or_default();
                    url = url.join(to).map_err(|_| strange())?;
                }
                404 => return Err(unknown()),
                // Apple says 403 when there were too many
                403 | 429 => return Err(Error::new(429, "too many questions for the site, try later")),
                _ => return Err(Error::new(502, "the site does not work now, try later")),
            }
        }
        Err(strange())
    }

    fn search(&self, source: Source, title: &str, author: &str) -> Result<Vec<Book>> {
        let question = source.question(title, author);
        let mut url = self.address(&format!("{}{}", question.site, question.path))?;
        if !question.words.is_empty() {
            url.query_pairs_mut().extend_pairs(question.words);
        }
        let closest = |names: Vec<String>| {
            // of two equal ones the first, it is the main name
            names.into_iter().rev().max_by_key(|name| common(name, title))
        };
        source.read(&self.ask(source, url, question.body.as_deref(), WAIT)?, &closest)
    }

    /// The books of one site, the most similar first. The page asks all the sites at once.
    pub fn find(&self, source: Source, title: &str, author: &str) -> Result<Vec<Found>> {
        let (title, author) = (title.trim(), author.trim());
        if title.is_empty() {
            return Err(Error::field("title", "write a title"));
        }
        let start = Instant::now();
        let mut books: Vec<(u32, Book)> = Vec::new();
        let mut asked: Vec<(String, String)> = Vec::new();
        for (short, name) in questions(title, author) {
            let name = if source.knows_authors() { name } else { surname(&name) };
            let question = (short, name);
            if asked.contains(&question) || (!asked.is_empty() && start.elapsed() > PATIENCE) {
                continue;
            }
            for book in self.search(source, &question.0, &question.1)? {
                let like = likeness(&book, title, author).max(likeness(&book, &question.0, author));
                if like >= ALIKE && books.iter().all(|(_, known)| known.id != book.id) {
                    books.push((like, book));
                }
            }
            if books.iter().any(|(like, _)| *like >= GOOD) {
                break;
            }
            asked.push(question);
        }
        // a book that is certainly the one goes first, and of two such books the one with a cover
        books.sort_by_key(|(like, book)| std::cmp::Reverse(like * 10 + u32::from(book.cover.is_some()) * 40));
        books.truncate(MANY);
        Ok(self.remember(source, books))
    }

    fn remember(&self, source: Source, books: Vec<(u32, Book)>) -> Vec<Found> {
        let mut known = self.known.lock().unwrap_or_else(PoisonError::into_inner);
        if known.len() > MAX_KNOWN {
            known.clear();
        }
        let name = serde_json::to_value(source).ok();
        let name = name.as_ref().and_then(|name| name.as_str()).unwrap_or_default();
        let found = books.into_iter().map(|(like, book)| {
            let id = format!("{name}:{}", book.id);
            let found = Found {
                id: id.clone(),
                source,
                title: book.title,
                author: book.author,
                year: book.year,
                language: book.language,
                genres: book.genres,
                about: book.about,
                has_more: book.more.is_some(),
                has_cover: book.cover.is_some(),
                like,
            };
            known.insert(id, Known { source, more: book.more, cover: book.cover });
            found
        });
        found.collect()
    }

    fn known<T>(&self, id: &str, take: impl Fn(&Known) -> Option<T>) -> Result<(Source, T)> {
        let known = self.known.lock().unwrap_or_else(PoisonError::into_inner);
        let one = known.get(id).ok_or_else(unknown)?;
        Ok((one.source, take(one).ok_or_else(unknown)?))
    }

    /// The whole description.
    pub fn about(&self, id: &str) -> Result<Option<String>> {
        let (source, address) = self.known(id, |known| known.more.clone())?;
        Ok(source.read_about(&self.ask(source, self.address(&address)?, None, WAIT)?))
    }

    pub fn cover(&self, id: &str, small: bool) -> Result<Vec<u8>> {
        let (source, (little, big)) = self.known(id, |known| known.cover.clone())?;
        let address = if small { little } else { big };
        let mut picture = self.ask(source, self.address(&address)?, None, WAIT_COVER)?;
        if is_no_cover(&picture)
            && let Some(address) = smaller(&address)
        {
            picture = self.ask(source, self.address(&address)?, None, WAIT_COVER)?;
        }
        if is_no_cover(&picture) { Err(unknown()) } else { Ok(picture) }
    }
}

#[cfg(test)]
mod tests {
    use super::{ALIKE, Book, GOOD, likeness, main_title, questions, sounds, surname};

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
        let book =
            |title: &str, author: &str| Book { title: title.into(), author: Some(author.into()), ..Book::default() };
        let like = |title, author| likeness(&book(title, author), "The Time Machine: An Invention", "Wells, H. G.");
        assert!(like("The Time Machine", "Herbert George Wells") > GOOD);
        assert!(like("The Time Machine", "Herbert George Wells") > like("The Time Ships", "Stephen Baxter"));
        assert!((ALIKE..GOOD).contains(&like("The Time Machine", "Герберт Уэллс")));
        assert!(like("The Machine Stops", "E. M. Forster") < ALIKE);
        for (one, other) in [("Нұрпейісов", "Нурпеисов"), ("Herbert", "Герберт"), ("Rowling", "Роулинг")]
        {
            assert_eq!(sounds(&one.to_lowercase()), sounds(&other.to_lowercase()));
        }
        let found = likeness(&book("Қан мен тер", "Абдижамил Нурпеисов"), "Қан мен тер", "Әбдіжәміл Нұрпейісов");
        assert!(found > GOOD);
    }
}
