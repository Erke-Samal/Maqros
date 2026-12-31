// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! The sites that know books: how each of them is asked and what its answer says. Nothing here uses the network.
//!
//! None of them wants a key. The address of Google Books is its old one, the new one answers only to keys: if it goes away
//! one day, the other four still answer.
use maqros_core::{Error, Result, without_tags};
use serde::{Deserialize, Serialize};
use tauri::Url;

const MAX_GENRES: usize = 5;
const MAX_ABOUT: usize = 10_000;
const FIELDS: &str =
    "key,title,author_name,first_publish_year,cover_i,subject,editions,editions.title,editions.cover_i";
const MANGA: &str = "query($s:String){Page(perPage:5){media(search:$s,type:MANGA,isAdult:false){id \
    title{romaji english native} synonyms startDate{year} genres description(asHtml:false) \
    coverImage{extraLarge large} staff(perPage:4,sort:RELEVANCE){edges{role node{name{full}}}}}}}";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Google,
    Apple,
    FantLab,
    AniList,
    OpenLibrary,
}

/// One book of one site.
#[derive(Debug, Default, PartialEq)]
pub struct Book {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub year: Option<i64>,
    pub language: Option<String>,
    pub genres: Vec<String>,
    /// The whole description, when it has come at once.
    pub about: Option<String>,
    /// Where the whole description is.
    pub more: Option<String>,
    /// The addresses of the small and of the big picture.
    pub cover: Option<(String, String)>,
}

/// What to send. The body is for a site that wants a question in json.
pub struct Question {
    pub site: &'static str,
    pub path: String,
    pub words: Vec<(&'static str, String)>,
    pub body: Option<String>,
}

fn strange() -> Error {
    Error::new(502, "the site has a strange answer")
}

fn filled(text: &str) -> Option<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then_some(text)
}

/// "2020-12-22" and "1975-09-01T07:00:00Z" are both years for the shelf.
fn year_of(date: &str) -> Option<i64> {
    date.get(..4)?.parse().ok().filter(|year| *year > 0)
}

/// Marks of the sites, like "open_syllabus_project" and "nyt:fiction=2011", are not genres, and "Books" says nothing.
fn genres(names: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut genres: Vec<String> = Vec::new();
    for name in names {
        let is_mark = name.chars().count() > 40
            || name.contains(['_', ':', '=', '('])
            || name.starts_with("Open Library")
            || name.ends_with(" in fiction")
            || name == "Books";
        if !is_mark && !genres.contains(&name) && genres.len() < MAX_GENRES {
            genres.push(name);
        }
    }
    genres
}

/// Words without html and without the names of the sources at the end.
fn about(text: &str) -> Option<String> {
    let mut text = without_tags(text);
    for end in ["\n----", "([source", "(Source:", "\nNotes:", "\nNote:"] {
        if let Some(place) = text.find(end) {
            text.truncate(place);
        }
    }
    let text = text.trim();
    (!text.is_empty()).then(|| text.chars().take(MAX_ABOUT).collect())
}

/// FantLab writes [b]marks[/b] in place of tags. "[1]" and "[...]" are words.
fn without_marks(text: &str) -> String {
    let mut open = String::new();
    let mut rest = text;
    while let Some(start) = rest.find('[') {
        open.push_str(&rest[..start]);
        let mark = &rest[start + 1..];
        let end = mark.find(']').filter(|end| {
            let name = mark[..*end].trim_start_matches('/').split('=').next().unwrap_or_default();
            !name.is_empty() && name.len() <= 12 && name.bytes().all(|letter| letter.is_ascii_alphabetic())
        });
        rest = if let Some(end) = end {
            &mark[end + 1..]
        } else {
            open.push('[');
            mark
        };
    }
    open + rest
}

impl Source {
    /// Only these hosts and what is under them may be asked, also after a redirect.
    pub fn sites(self) -> &'static [&'static str] {
        match self {
            Source::Google => &["books.google.com", "googleusercontent.com"],
            Source::Apple => &["itunes.apple.com", "mzstatic.com"],
            Source::FantLab => &["fantlab.ru"],
            Source::AniList => &["anilist.co"],
            // the covers themselves lie in the Internet Archive
            Source::OpenLibrary => &["openlibrary.org", "archive.org"],
        }
    }

    pub fn allows(self, url: &Url) -> bool {
        let near =
            |host: &str, site: &str| host.strip_suffix(site).is_some_and(|rest| rest.is_empty() || rest.ends_with('.'));
        url.scheme() == "https"
            && url.port().is_none()
            && url.host_str().is_some_and(|host| self.sites().iter().any(|site| near(host, site)))
    }

    /// Only this one has a place for an author. The others look for words, and the first name is too much for them.
    pub fn knows_authors(self) -> bool {
        self == Source::OpenLibrary
    }

    pub fn question(self, title: &str, author: &str) -> Question {
        let words = format!("{title} {author}").trim().to_string();
        let question = |site, path: &str, words| Question { site, path: path.into(), words, body: None };
        match self {
            Source::Google => question(
                "https://books.google.com",
                "/books/feeds/volumes",
                vec![("max-results", "10".into()), ("q", words)],
            ),
            Source::Apple => question(
                "https://itunes.apple.com",
                "/search",
                vec![
                    ("media", "ebook".into()),
                    ("entity", "ebook".into()),
                    ("country", "us".into()),
                    ("limit", "10".into()),
                    ("term", words),
                ],
            ),
            Source::FantLab => question(
                "https://api.fantlab.ru",
                "/search-works",
                vec![("page", "1".into()), ("onlymatches", "1".into()), ("q", words)],
            ),
            Source::AniList => {
                let body = serde_json::json!({ "query": MANGA, "variables": { "s": title } }).to_string();
                Question { body: Some(body), ..question("https://graphql.anilist.co", "/", vec![]) }
            }
            Source::OpenLibrary => {
                let mut words = vec![("title", title.to_string())];
                if !author.is_empty() {
                    words.push(("author", author.to_string()));
                }
                words.extend([("limit", "8".to_string()), ("fields", FIELDS.to_string())]);
                question("https://openlibrary.org", "/search.json", words)
            }
        }
    }

    /// closest = the most similar of some names of one book to what the reader has written.
    pub fn read(self, answer: &[u8], closest: &dyn Fn(Vec<String>) -> Option<String>) -> Result<Vec<Book>> {
        match self {
            Source::Google => read_google(answer),
            Source::Apple => read_apple(answer),
            Source::FantLab => read_fantlab(answer, closest),
            Source::AniList => read_anilist(answer, closest),
            Source::OpenLibrary => read_open_library(answer),
        }
    }

    /// The whole description from the page of one book.
    pub fn read_about(self, answer: &[u8]) -> Option<String> {
        match self {
            Source::Google => entries(answer).ok()?.pop()?.about,
            Source::FantLab => {
                let work: FantLabPage = serde_json::from_slice(answer).ok()?;
                about(&without_marks(&work.work_description?))
            }
            Source::OpenLibrary => match serde_json::from_slice::<Description>(answer).ok()?.description? {
                Text::Plain(text) | Text::Typed { value: text } => about(&text),
            },
            Source::Apple | Source::AniList => None,
        }
    }
}

// ---------- Google Books: a feed in xml ----------
fn entries(answer: &[u8]) -> Result<Vec<Book>> {
    let text = String::from_utf8_lossy(answer);
    let document = roxmltree::Document::parse(&text).map_err(|_| strange())?;
    let books = document.descendants().filter(|node| node.tag_name().name() == "entry").filter_map(|entry| {
        let texts = |name: &'static str| {
            let all = entry.children().filter(move |child| child.tag_name().name() == name);
            all.filter_map(|child| filled(child.text()?))
        };
        let is_id = |id: &String| {
            id.len() <= 40 && id.bytes().all(|letter| letter.is_ascii_alphanumeric() || b"-_".contains(&letter))
        };
        let id = texts("identifier").next().filter(is_id)?;
        // a book without this link has a gray sheet in place of a cover
        let has_cover = entry.children().any(|child| {
            child.tag_name().name() == "link" && child.attribute("rel").is_some_and(|rel| rel.ends_with("/thumbnail"))
        });
        let picture =
            |zoom| format!("https://books.google.com/books/content?id={id}&printsec=frontcover&img=1&zoom={zoom}");
        let authors: Vec<String> = texts("creator").take(3).collect();
        Some(Book {
            title: texts("title").next()?,
            author: (!authors.is_empty()).then(|| authors.join(", ")),
            year: texts("date").next().as_deref().and_then(year_of),
            language: texts("language").next().filter(|code| code != "un"),
            genres: genres(texts("subject")),
            about: entry
                .children()
                .find(|child| child.tag_name().name() == "description")
                .and_then(|child| about(child.text()?)),
            cover: has_cover.then(|| (picture(2), picture(0))),
            more: None,
            id,
        })
    });
    Ok(books.collect())
}

/// The descriptions in the list are cut.
fn read_google(answer: &[u8]) -> Result<Vec<Book>> {
    let mut books = entries(answer)?;
    for book in &mut books {
        if book.about.take().is_some() {
            book.more = Some(format!("https://books.google.com/books/feeds/volumes/{}", book.id));
        }
    }
    Ok(books)
}

/// Google has some covers only in the smallest size.
pub fn smaller(address: &str) -> Option<String> {
    Some(format!("{}zoom=1", address.strip_suffix("zoom=2")?))
}

/// It answers with a sheet "image not available" and not with an error.
pub fn is_no_cover(picture: &[u8]) -> bool {
    let number =
        |at: usize| picture.get(at..at + 4).map(|four| u32::from_be_bytes([four[0], four[1], four[2], four[3]]));
    let is_png = picture.starts_with(b"\x89PNG") && picture.get(24) == Some(&8);
    let sheet = (number(16).unwrap_or_default(), number(20).unwrap_or_default(), picture.get(25).copied());
    // the middle one is in color, a real cover of this size is many times bigger
    is_png && picture.len() < 17_000 && [(575, 750, Some(0)), (300, 391, Some(2)), (128, 170, Some(0))].contains(&sheet)
}

// ---------- Apple Books ----------
#[derive(Deserialize)]
struct AppleAnswer {
    results: Vec<AppleBook>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppleBook {
    track_id: Option<u64>,
    track_name: Option<String>,
    artist_name: Option<String>,
    release_date: Option<String>,
    #[serde(default)]
    genres: Vec<String>,
    description: Option<String>,
    artwork_url100: Option<String>,
}

fn read_apple(answer: &[u8]) -> Result<Vec<Book>> {
    let answer: AppleAnswer = serde_json::from_slice(answer).map_err(|_| strange())?;
    let books = answer.results.into_iter().filter_map(|book| {
        // the size is a part of the address
        let picture = |size| Some(book.artwork_url100.as_deref()?.replace("100x100bb", size));
        Some(Book {
            id: book.track_id?.to_string(),
            cover: picture("200x300bb").zip(picture("1000x1500bb")),
            title: filled(&book.track_name?)?,
            author: book.artist_name.as_deref().and_then(filled),
            year: book.release_date.as_deref().and_then(year_of),
            genres: genres(book.genres),
            about: book.description.as_deref().and_then(about),
            ..Book::default()
        })
    });
    Ok(books.collect())
}

// ---------- FantLab ----------
#[derive(Deserialize)]
struct FantLabWork {
    work_id: u64,
    #[serde(default)]
    rusname: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    all_autor_rusname: String,
    year: Option<i64>,
    pic_edition_id: Option<u64>,
    pic_edition_id_auto: Option<u64>,
}

#[derive(Deserialize)]
struct FantLabPage {
    work_description: Option<String>,
}

fn read_fantlab(answer: &[u8], closest: &dyn Fn(Vec<String>) -> Option<String>) -> Result<Vec<Book>> {
    let works: Vec<FantLabWork> = serde_json::from_slice(answer).map_err(|_| strange())?;
    let books = works.into_iter().filter_map(|work| {
        let edition = work.pic_edition_id.filter(|id| *id > 0).or(work.pic_edition_id_auto.filter(|id| *id > 0));
        let picture = edition.map(|id| format!("https://fantlab.ru/images/editions/big/{id}"));
        Some(Book {
            id: work.work_id.to_string(),
            title: closest([work.rusname, work.name].iter().filter_map(|name| filled(name)).collect())?,
            author: filled(&work.all_autor_rusname),
            year: work.year.filter(|year| *year > 0),
            more: Some(format!("https://api.fantlab.ru/work/{}", work.work_id)),
            cover: picture.map(|picture| (picture.clone(), picture)), // it has one size
            ..Book::default()
        })
    });
    Ok(books.collect())
}

// ---------- AniList: manga ----------
#[derive(Deserialize)]
struct AniAnswer {
    data: AniData,
}
#[derive(Deserialize)]
struct AniData {
    #[serde(rename = "Page")]
    page: AniPage,
}
#[derive(Deserialize)]
struct AniPage {
    media: Vec<Manga>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manga {
    id: u64,
    title: AniTitle,
    #[serde(default)]
    synonyms: Vec<String>,
    start_date: Option<AniDate>,
    #[serde(default)]
    genres: Vec<String>,
    description: Option<String>,
    cover_image: Option<AniCover>,
    staff: Option<AniStaff>,
}
#[derive(Deserialize)]
struct AniTitle {
    romaji: Option<String>,
    english: Option<String>,
    native: Option<String>,
}
#[derive(Deserialize)]
struct AniDate {
    year: Option<i64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AniCover {
    extra_large: Option<String>,
    large: Option<String>,
}
#[derive(Deserialize)]
struct AniStaff {
    edges: Vec<AniEdge>,
}
#[derive(Deserialize)]
struct AniEdge {
    role: Option<String>,
    node: AniPerson,
}
#[derive(Deserialize)]
struct AniPerson {
    name: AniName,
}
#[derive(Deserialize)]
struct AniName {
    full: Option<String>,
}

fn read_anilist(answer: &[u8], closest: &dyn Fn(Vec<String>) -> Option<String>) -> Result<Vec<Book>> {
    let answer: AniAnswer = serde_json::from_slice(answer).map_err(|_| strange())?;
    let books = answer.data.page.media.into_iter().filter_map(|manga| {
        // translators and assistants are in the same list
        let is_author = |edge: &AniEdge| {
            edge.role
                .as_deref()
                .is_some_and(|role| role.starts_with("Story") || role.starts_with("Original") || role == "Art")
        };
        let people = manga.staff.into_iter().flat_map(|staff| staff.edges);
        let authors: Vec<String> = people.filter(is_author).filter_map(|edge| edge.node.name.full).take(2).collect();
        let names = [manga.title.english, manga.title.romaji, manga.title.native].into_iter().flatten();
        let cover = manga.cover_image.and_then(|cover| {
            let big = cover.extra_large.or_else(|| cover.large.clone())?;
            Some((cover.large.unwrap_or_else(|| big.clone()), big))
        });
        Some(Book {
            id: manga.id.to_string(),
            title: closest(names.chain(manga.synonyms).filter_map(|name| filled(&name)).collect())?,
            author: (!authors.is_empty()).then(|| authors.join(", ")),
            year: manga.start_date.and_then(|date| date.year),
            genres: genres(manga.genres),
            about: manga.description.as_deref().and_then(about),
            cover,
            ..Book::default()
        })
    });
    Ok(books.collect())
}

// ---------- Open Library ----------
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

fn read_open_library(answer: &[u8]) -> Result<Vec<Book>> {
    let answer: Answer = serde_json::from_slice(answer).map_err(|_| strange())?;
    // no cover can be 0 or -1
    let is_cover = |number: &i64| *number > 0;
    let books = answer.docs.into_iter().filter_map(|work| {
        let id =
            work.key.strip_prefix("/works/").filter(|id| id.bytes().all(|letter| letter.is_ascii_alphanumeric()))?;
        // the edition that has the words of the reader, so a translated book has its own title and cover
        let edition = work.editions.and_then(|editions| editions.docs.into_iter().next());
        let (title, own_cover) = edition.map(|edition| (edition.title, edition.cover_i)).unwrap_or_default();
        let cover = own_cover.filter(is_cover).or(work.cover_i.filter(is_cover));
        let picture = |size, number| format!("https://covers.openlibrary.org/b/id/{number}-{size}.jpg?default=false");
        Some(Book {
            id: id.to_string(),
            title: filled(&title.unwrap_or(work.title))?,
            author: (!work.author_name.is_empty())
                .then(|| work.author_name.into_iter().take(3).collect::<Vec<_>>().join(", ")),
            year: work.first_publish_year.filter(|year| *year > 0),
            genres: genres(work.subject),
            more: Some(format!("https://openlibrary.org/works/{id}.json")),
            cover: cover.map(|number| (picture("M", number), picture("L", number))),
            ..Book::default()
        })
    });
    Ok(books.collect())
}

#[cfg(test)]
mod tests {
    use super::{Source, about, is_no_cover, smaller};
    use tauri::Url;

    fn read(source: Source, answer: &str) -> Vec<super::Book> {
        source
            .read(answer.as_bytes(), &|names| names.into_iter().find(|name| name == "Берсерк" || name == "Дюна"))
            .unwrap()
    }

    #[test]
    fn the_feed_of_google() {
        let feed = "<?xml version='1.0'?><feed xmlns='http://www.w3.org/2005/Atom' xmlns:dc='http://purl.org/dc/terms'>
            <title>Search</title><entry><title type='text'>Абай жолы</title>
            <link rel='http://schemas.google.com/books/2008/thumbnail' href='http://books.google.com/x?id=1&amp;zoom=5'/>
            <dc:creator>Мухтар Әуезов</dc:creator><dc:date>2020-12-22</dc:date><dc:description>Роман ...</dc:description>
            <dc:identifier>F6n4EAAAQBAJ</dc:identifier><dc:identifier>ISBN:601041282X</dc:identifier><dc:language>kk</dc:language>
            <dc:subject>Fiction</dc:subject><dc:title>Абай жолы</dc:title><dc:title>роман</dc:title></entry>
            <entry><title>Bad</title><dc:identifier>../x</dc:identifier></entry>
            <entry><title>No cover</title><dc:identifier>a-_1</dc:identifier></entry></feed>";
        let books = read(Source::Google, feed);
        assert_eq!(books.len(), 2);
        assert_eq!((books[0].title.as_str(), books[0].author.as_deref()), ("Абай жолы", Some("Мухтар Әуезов")));
        assert_eq!((books[0].year, books[0].language.as_deref()), (Some(2020), Some("kk")));
        assert_eq!(books[0].more.as_deref(), Some("https://books.google.com/books/feeds/volumes/F6n4EAAAQBAJ"));
        assert!(books[0].cover.as_ref().is_some_and(|(_, big)| big.ends_with("zoom=0")));
        assert_eq!((books[1].cover.as_ref(), books[1].more.as_ref()), (None, None));
        let page = "<entry xmlns:dc='d'><title>A</title><dc:identifier>a</dc:identifier><dc:description>All &lt;b>words&lt;/b></dc:description></entry>";
        assert_eq!(Source::Google.read_about(page.as_bytes()).as_deref(), Some("All words"));
        assert!(Source::Google.read(b"<html>", &|_| None).is_err());
    }

    #[test]
    fn the_answers_in_json() {
        let books = read(
            Source::Apple,
            r#"{"resultCount":2,"results":[{"trackId":5,"trackName":"Dune","artistName":"Frank Herbert","releaseDate":"1975-09-01T07:00:00Z",
               "genres":["Science Fiction","Books"],"description":"<b>Arrakis</b><br />and more","artworkUrl100":"https://is1-ssl.mzstatic.com/a.jpg/100x100bb.jpg"},
               {"trackName":"No number"}]}"#,
        );
        assert_eq!((books.len(), books[0].year, books[0].genres.len()), (1, Some(1975), 1));
        assert!(books[0].about.as_deref().is_some_and(|about| about.starts_with("Arrakis") && !about.contains('<')));
        assert_eq!(books[0].cover.as_ref().unwrap().1, "https://is1-ssl.mzstatic.com/a.jpg/1000x1500bb.jpg");

        let books = read(
            Source::FantLab,
            r#"[{"work_id":569,"rusname":" Дюна ","name":"Dune","all_autor_rusname":"Фрэнк Герберт","year":1965,"pic_edition_id":0,"pic_edition_id_auto":143403},
               {"work_id":1,"rusname":"","name":""}]"#,
        );
        assert_eq!((books.len(), books[0].title.as_str(), books[0].year), (1, "Дюна", Some(1965)));
        assert_eq!(books[0].cover.as_ref().unwrap().1, "https://fantlab.ru/images/editions/big/143403");
        let page = r#"{"work_description":"[b]Арракис[/b] и [USER=5]кто-то[/USER], глава [1]"}"#;
        assert_eq!(Source::FantLab.read_about(page.as_bytes()).as_deref(), Some("Арракис и кто-то, глава [1]"));

        let books = read(
            Source::AniList,
            r#"{"data":{"Page":{"media":[{"id":30002,"title":{"romaji":"Berserk","english":null,"native":"x"},"synonyms":["Берсерк"],"startDate":{"year":1989},
               "genres":["Action"],"description":"Guts.<br>\n<br>\n(Source: Dark Horse)","coverImage":{"extraLarge":"https://s4.anilist.co/b.jpg","large":"https://s4.anilist.co/s.jpg"},
               "staff":{"edges":[{"role":"Story & Art (vols 1-41)","node":{"name":{"full":"Kentarou Miura"}}},{"role":"Translator (English)","node":{"name":{"full":"No One"}}}]}}]}}}"#,
        );
        assert_eq!((books[0].title.as_str(), books[0].author.as_deref()), ("Берсерк", Some("Kentarou Miura")));
        assert_eq!((books[0].about.as_deref(), books[0].year), (Some("Guts."), Some(1989)));
        assert_eq!(books[0].cover, Some(("https://s4.anilist.co/s.jpg".into(), "https://s4.anilist.co/b.jpg".into())));
    }

    #[test]
    fn the_edition_with_the_words_of_the_reader() {
        let books = read(
            Source::OpenLibrary,
            r#"{"docs":[
            {"key":"/works/OL1W","title":"The Time Machine","author_name":["H. G. Wells"],"first_publish_year":1895,"cover_i":5,
             "subject":["Time travel","open_syllabus_project","nyt:fiction=2011","Scientists in fiction","Fiction"],
             "editions":{"docs":[{"title":"Машина времени","cover_i":7}]}},
            {"key":"/works/OL2W","title":"Other","first_publish_year":0,"cover_i":-1,"editions":{"docs":[]}},
            {"key":"/works/../x","title":"Bad"}]}"#,
        );
        assert_eq!((books.len(), books[0].title.as_str(), books[0].year), (2, "Машина времени", Some(1895)));
        assert_eq!(books[0].genres, ["Time travel", "Fiction"]);
        assert!(books[0].cover.as_ref().unwrap().1.contains("/b/id/7-L.jpg"));
        assert_eq!((books[1].year, books[1].cover.as_ref(), books[1].author.as_deref()), (None, None, None));
        for json in [
            r#"{"description":"A traveller.\r\n\n----------\nAlso in: [x](https://a.org)"}"#,
            r#"{"description":{"type":"/type/text","value":"A traveller. ([source][1])"}}"#,
        ] {
            assert_eq!(Source::OpenLibrary.read_about(json.as_bytes()).as_deref(), Some("A traveller."));
        }
        assert_eq!(Source::OpenLibrary.read_about(b"{}"), None);
        assert_eq!(about(" <br> "), None);
    }

    #[test]
    fn a_gray_sheet_is_not_a_cover() {
        let png = |width: u32, height: u32, kind: u8| {
            let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
            png.extend([width.to_be_bytes(), height.to_be_bytes()].concat());
            png.extend([8, kind, 0, 0, 0]);
            png
        };
        assert!(is_no_cover(&png(575, 750, 0)) && is_no_cover(&png(300, 391, 2)) && is_no_cover(&png(128, 170, 0)));
        assert!(!is_no_cover(&[png(300, 391, 2), vec![0; 60_000]].concat()));
        assert_eq!(
            smaller("https://books.google.com/x?id=1&zoom=2").as_deref(),
            Some("https://books.google.com/x?id=1&zoom=1")
        );
        assert_eq!(smaller("https://books.google.com/x?id=1&zoom=0"), None);
        assert!(!is_no_cover(&png(575, 750, 2)) && !is_no_cover(&png(600, 900, 0)) && !is_no_cover(b"\xff\xd8"));
    }

    #[test]
    fn every_site_leads_only_to_itself() {
        let allowed = |source: Source, url| source.allows(&Url::parse(url).unwrap());
        assert!(allowed(Source::OpenLibrary, "https://covers.openlibrary.org/b/id/1-L.jpg"));
        assert!(allowed(Source::OpenLibrary, "https://ia800505.us.archive.org/view_archive.php?archive=/35"));
        assert!(allowed(Source::Apple, "https://is1-ssl.mzstatic.com/image/a.jpg"));
        assert!(allowed(Source::Google, "https://books.google.com/books/content?id=1"));
        for (source, url) in [
            (Source::OpenLibrary, "http://openlibrary.org/"),
            (Source::OpenLibrary, "https://notarchive.org/"),
            (Source::OpenLibrary, "https://archive.org.bad.com/"),
            (Source::OpenLibrary, "https://openlibrary.org:8443/"),
            (Source::Google, "https://accounts.google.com/"),
            (Source::Apple, "https://archive.org/"),
        ] {
            assert!(!allowed(source, url), "{url}");
        }
    }
}
