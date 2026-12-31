// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Two libraries that everybody knows, for "Find a book on the internet": Project Gutenberg and Wikisource. Both give only
//! books that are free by law. They are asked after the reader has pressed the button, and only the words go there.
//!
//! For `Catalogs` they are catalogs that nobody has added: the same checks of every address, the same links in numbers.
use maqros_core::{Catalog, Entry, Error, Feed, Result};
use serde_json::Value;
use std::sync::LazyLock;
use tauri::Url;

const GUTENBERG: &str = "gutenberg";
const EXPORT: &str = "ws-export.wmcloud.org";
const MANY: usize = 30;

/// The tests have their own site.
static TEST: LazyLock<Option<Url>> =
    LazyLock::new(|| std::env::var("MAQROS_TEST_LIBRARIES").ok().and_then(|url| Url::parse(&url).ok()));

/// The name for the page, the name for the reader, the site.
const LIBRARIES: [(&str, &str, &str); 4] = [
    (GUTENBERG, "Project Gutenberg", "https://www.gutenberg.org/"),
    ("wikisource-ru", "Викитека", "https://ru.wikisource.org/"),
    ("wikisource-en", "Wikisource", "https://en.wikisource.org/"),
    // Kazakh has no site of its own, its texts are in the common one
    ("wikisource-mul", "Wikisource", "https://wikisource.org/"),
];

fn address(text: &str) -> Result<Url> {
    let url = Url::parse(text).map_err(|_| Error::new(502, "the catalog has a wrong link"))?;
    let Some(test) = TEST.as_ref() else { return Ok(url) };
    let place = format!("{}?{}", url.path(), url.query().unwrap_or_default());
    test.join(&place).map_err(|_| Error::new(502, "the catalog has a wrong link"))
}

pub fn library(id: &str) -> Option<Catalog> {
    let (id, title, site) = LIBRARIES.into_iter().find(|(name, ..)| *name == id)?;
    let url = address(site).ok()?.to_string();
    Some(Catalog { id: id.into(), title: title.into(), url, user: None, password: None })
}

/// The program that makes a book out of the pages of Wikisource has its own address.
pub fn sites(catalog: &Catalog) -> &'static [&'static str] {
    if catalog.id.starts_with("wikisource-") && library(&catalog.id).is_some() { &[EXPORT] } else { &[] }
}

/// Where to ask. `exact` = only in the titles, otherwise the site says what was meant.
pub fn question(library: &str, text: &str, exact: bool) -> Result<Url> {
    let (_, _, site) = LIBRARIES.into_iter().find(|(name, ..)| *name == library).ok_or_else(unknown)?;
    if library == GUTENBERG {
        let mut url = address(&format!("{site}ebooks/search.opds/"))?;
        url.query_pairs_mut().clear().append_pair("query", text);
        return Ok(url);
    }
    let words = words(text);
    let words = if exact {
        words.iter().map(|word| format!("intitle:{word}")).collect::<Vec<_>>().join(" ")
    } else {
        words.join(" ")
    };
    let mut url = address(&format!("{site}w/api.php"))?;
    url.query_pairs_mut().clear().extend_pairs([
        ("action", "query"),
        ("format", "json"),
        ("formatversion", "2"),
        ("generator", "search"),
        ("gsrsearch", &words),
        ("gsrlimit", "50"),
        ("gsrnamespace", "0"),
        ("gsrinfo", "suggestion"),
        ("prop", "pageprops"),
        ("ppprop", "disambiguation"),
    ]);
    Ok(url)
}

/// The same question to the site, only for what was meant: "приступление" is "преступление".
pub fn correction(library: &str, text: &str) -> Result<Url> {
    let mut url = question(library, text, false)?;
    url.query_pairs_mut().clear().extend_pairs([
        ("action", "query"),
        ("format", "json"),
        ("formatversion", "2"),
        ("list", "search"),
        ("srsearch", &words(text).join(" ")),
        ("srlimit", "1"),
        ("srinfo", "suggestion"),
        ("srprop", ""),
    ]);
    Ok(url)
}

pub fn unknown() -> Error {
    Error::new(404, "there is no such library")
}

pub fn is_wikisource(library: &str) -> bool {
    library.starts_with("wikisource-")
}

fn words(text: &str) -> Vec<String> {
    let text = text.to_lowercase();
    text.split(|letter: char| !letter.is_alphanumeric()).filter(|word| !word.is_empty()).map(str::to_string).collect()
}

fn answer(json: &[u8]) -> Result<Value> {
    let answer: Value = serde_json::from_slice(json).map_err(|_| strange())?;
    // "Search is currently too busy"
    if answer.get("error").is_some() { Err(Error::new(503, "the library is busy now, try again")) } else { Ok(answer) }
}

fn strange() -> Error {
    Error::new(502, "the site has a strange answer")
}

pub fn read_correction(json: &[u8]) -> Result<Option<String>> {
    Ok(answer(json)?["query"]["searchinfo"]["suggestion"].as_str().map(str::to_string))
}

/// "Нос (Гоголь)" is the book "Нос" by "Гоголь". In English the brackets say which edition it is.
fn title_and_author(library: &str, page: &str) -> (String, Option<String>) {
    let split = page.strip_suffix(')').and_then(|page| page.rsplit_once(" ("));
    match split {
        Some((title, author)) if library == "wikisource-ru" && !author.contains(|c: char| c.is_ascii_digit()) => {
            // "Гейне; Вейнберг" = the author and the translator
            (title.to_string(), author.split(['/', ';']).next().map(|name| name.trim().to_string()))
        }
        _ => (page.to_string(), None),
    }
}

/// A big book has a page for every chapter: "Война и мир (Толстой)/Том 1". Only the book itself is shown.
pub fn read_pages(library: &str, text: &str, json: &[u8]) -> Result<Feed> {
    let answer = answer(json)?;
    let mut pages: Vec<&Value> = answer["query"]["pages"].as_array().into_iter().flatten().collect();
    pages.sort_by_key(|page| page["index"].as_i64());
    // one half of a word is enough, the endings can be different
    let begins: Vec<String> =
        words(text).iter().map(|word| word.chars().take(word.chars().count().div_ceil(2).max(3)).collect()).collect();
    let mut entries: Vec<(usize, Entry)> = Vec::new();
    let mut seen: Vec<&str> = Vec::new();
    for page in pages {
        let name = page["title"].as_str().unwrap_or_default();
        let is_list = page["pageprops"].get("disambiguation").is_some();
        let root = name.split('/').next().unwrap_or_default();
        let found = words(root);
        // an article of an encyclopedia is not a book: "ЭСБЕ/Преступление" is inside of "ЭСБЕ"
        let is_it = begins.iter().all(|begin| found.iter().any(|word| word.starts_with(begin.as_str())));
        if is_list || !is_it || seen.contains(&root) {
            continue;
        }
        seen.push(root);
        let (title, author) = title_and_author(library, root);
        let lang = library.trim_start_matches("wikisource-");
        let mut url = Url::parse(&format!("https://{EXPORT}/")).map_err(|_| strange())?;
        url.query_pairs_mut().extend_pairs([("format", "epub-3"), ("lang", lang), ("page", root)]);
        let files = vec![maqros_core::BookLink { format: "epub", url: address(url.as_str())?.to_string() }];
        // the title with the fewest other words is the one that was meant
        let other = words(&title).len().abs_diff(begins.len());
        entries.push((other, Entry { title, author, files, ..Entry::default() }));
    }
    entries.sort_by_key(|(other, _)| *other);
    let entries = entries.into_iter().take(MANY).map(|(_, entry)| entry).collect();
    Ok(Feed { title: text.to_string(), entries, ..Feed::default() })
}

/// A search in Project Gutenberg answers with links to the pages of the books. Where the files are is known from the number.
pub fn read_gutenberg(feed: Feed) -> Result<Feed> {
    let mut entries = Vec::new();
    for entry in feed.entries {
        let number = entry.open.as_deref().and_then(|link| link.rsplit('/').next()?.strip_suffix(".opds"));
        let Some(number) = number.filter(|number| !number.is_empty() && number.bytes().all(|sign| sign.is_ascii_digit()))
        else {
            continue; // a list of authors or subjects
        };
        let site = "https://www.gutenberg.org";
        let files = [("epub", format!("{site}/ebooks/{number}.epub3.images"))];
        entries.push(Entry {
            title: entry.title,
            author: entry.author.or(entry.summary),
            summary: None,
            cover: Some(address(&format!("{site}/cache/epub/{number}/pg{number}.cover.medium.jpg"))?.to_string()),
            open: None,
            files: files
                .into_iter()
                .map(|(format, url)| Ok(maqros_core::BookLink { format, url: address(&url)?.to_string() }))
                .collect::<Result<_>>()?,
        });
    }
    Ok(Feed { entries, ..feed })
}

#[cfg(test)]
mod tests {
    use super::{library, question, read_correction, read_gutenberg, read_pages, sites};
    use maqros_core::{Entry, Feed};

    #[test]
    fn only_books_of_wikisource_are_shown() {
        let json = r#"{"query":{"pages":[
            {"index":2,"title":"Преступление и наказание (Достоевский)/Эпилог/I"},
            {"index":1,"title":"Преступление и наказание","pageprops":{"disambiguation":""}},
            {"index":3,"title":"ЭСБЕ/Преступление и наказание"},
            {"index":4,"title":"О романе «Преступление и наказание» (Марков)"},
            {"index":5,"title":"Преступление и наказание (Достоевский)/Часть I"}]}}"#;
        let feed = read_pages("wikisource-ru", "преступления и наказание", json.as_bytes()).unwrap();
        let books: Vec<_> = feed.entries.iter().map(|entry| (entry.title.as_str(), entry.author.as_deref())).collect();
        assert_eq!(books[0], ("Преступление и наказание", Some("Достоевский")));
        assert_eq!(books[1].1, Some("Марков"));
        assert_eq!(books.len(), 2);
        assert!(feed.entries[0].files[0].url.starts_with("https://ws-export.wmcloud.org/?format=epub-3&lang=ru&page="));
        let feed = read_pages("wikisource-en", "time machine", r#"{"query":{"pages":[{"index":1,"title":"The Time Machine (Holt text)"}]}}"#.as_bytes()).unwrap();
        assert_eq!((feed.entries[0].title.as_str(), &feed.entries[0].author), ("The Time Machine (Holt text)", &None));
        assert!(read_pages("wikisource-ru", "а", b"{\"batchcomplete\":true}").unwrap().entries.is_empty());
        assert_eq!(read_pages("wikisource-ru", "а", br#"{"error":{}}"#).unwrap_err().status, 503);
        let meant = read_correction(r#"{"query":{"searchinfo":{"suggestion":"преступление"}}}"#.as_bytes()).unwrap();
        assert_eq!(meant.as_deref(), Some("преступление"));
    }

    #[test]
    fn a_book_of_gutenberg_is_known_by_its_number() {
        let entry = |open: &str| Entry { title: "A".into(), summary: Some("B".into()), open: Some(open.into()), ..Entry::default() };
        let feed = Feed { entries: vec![entry("/ebooks/authors/search.opds/?query=a"), entry("/ebooks/2554.opds")], ..Feed::default() };
        let feed = read_gutenberg(feed).unwrap();
        assert_eq!(feed.entries.len(), 1);
        assert_eq!(feed.entries[0].files[0].url, "https://www.gutenberg.org/ebooks/2554.epub3.images");
        assert_eq!(feed.entries[0].author.as_deref(), Some("B"));
    }

    #[test]
    fn words_can_not_change_the_address() {
        let url = question("wikisource-ru", "нос&action=delete intitle:/x/", true).unwrap();
        assert_eq!(url.host_str(), Some("ru.wikisource.org"));
        assert_eq!(url.query_pairs().filter(|(name, _)| name == "action").count(), 1);
        assert!(question("other", "a", true).is_err());
        assert!(library("6f0c").is_none());
        assert!(sites(&library("gutenberg").unwrap()).is_empty());
    }
}
