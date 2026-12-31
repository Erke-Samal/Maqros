// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Catalogs of books on the internet. Here an answer of a catalog is only read, the app asks for it (desktop/src/catalogs.rs).
//! OPDS 1 is xml, OPDS 2 is json.
use crate::db::{Library, now};
use crate::{Error, Result};
use roxmltree::{Document, Node};
use rusqlite::{OptionalExtension, Row, params};
use serde::Serialize;
use serde_json::Value;
use uuid::Uuid;

const MAX_ENTRIES: usize = 1000;
const MAX_SUMMARY: usize = 1200;
const ACQUISITION: &str = "http://opds-spec.org/acquisition";
const IMAGE: &str = "http://opds-spec.org/image";
const THUMBNAIL: &str = "http://opds-spec.org/image/thumbnail";

/// A type of a file and its ending. The first one that a book has is the best to read.
const TYPES: [(&str, &str); 30] = [
    ("application/epub+zip", "epub"),
    ("application/fb2", "fb2"),
    ("application/fb2+xml", "fb2"),
    ("application/x-fictionbook+xml", "fb2"),
    ("application/x-fictionbook", "fb2"),
    ("application/fb2+zip", "fb2.zip"),
    ("application/fb2.zip", "fb2.zip"),
    ("application/x-zip-compressed-fb2", "fb2.zip"),
    ("application/x-mobi8-ebook", "azw3"),
    ("application/vnd.amazon.mobi8-ebook", "azw3"),
    ("application/x-mobipocket-ebook", "mobi"),
    ("application/pdf", "pdf"),
    ("image/vnd.djvu", "djvu"),
    ("image/x-djvu", "djvu"),
    ("application/vnd.comicbook+zip", "cbz"),
    ("application/x-cbz", "cbz"),
    ("application/vnd.comicbook-rar", "cbr"),
    ("application/x-cbr", "cbr"),
    ("application/x-cb7", "cb7"),
    ("application/x-cbt", "cbt"),
    ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"),
    ("application/vnd.oasis.opendocument.text", "odt"),
    ("application/rtf", "rtf"),
    ("text/rtf", "rtf"),
    ("application/vnd.ms-htmlhelp", "chm"),
    ("application/x-chm", "chm"),
    ("application/vnd.palm", "pdb"),
    ("text/markdown", "md"),
    ("text/html", "html"),
    ("text/plain", "txt"),
];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Catalog {
    pub id: String,
    pub title: String,
    pub url: String,
    pub user: Option<String>,
    #[serde(skip)] // the page never needs it
    pub password: Option<String>,
}

/// One page of a catalog. The addresses are as the catalog wrote them, most of them are relative.
#[derive(Debug, Default, PartialEq)]
pub struct Feed {
    pub title: String,
    pub next: Option<String>,
    pub search: Option<Searching>,
    pub entries: Vec<Entry>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Searching {
    /// An address with a place for the words.
    Template(String),
    /// A file that says what the address is, see `search_template`.
    Description(String),
}

/// A book, or a list of books when it has `open`.
#[derive(Debug, Default, PartialEq)]
pub struct Entry {
    pub title: String,
    pub author: Option<String>,
    pub summary: Option<String>,
    pub cover: Option<String>,
    pub open: Option<String>,
    pub files: Vec<BookLink>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BookLink {
    /// The ending of the name: epub, fb2.zip...
    pub format: &'static str,
    pub url: String,
}

fn squeeze(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn some(text: &str) -> Option<String> {
    let text = squeeze(text);
    (!text.is_empty()).then_some(text)
}

/// A description is often html inside of text. Only its words are shown, so nothing in it can be run.
fn words_of(html: &str) -> Option<String> {
    let mut text = String::new();
    let mut rest = html;
    while let Some(start) = rest.find('<') {
        text.push_str(&rest[..start]);
        let tag = &rest[start + 1..];
        // "a < b" is not a tag
        let is_tag = tag.starts_with(|c: char| c.is_ascii_alphabetic() || c == '/' || c == '!');
        match tag.find('>') {
            Some(end) if is_tag => {
                text.push(' ');
                rest = &tag[end + 1..];
            }
            _ => {
                text.push('<');
                rest = tag;
            }
        }
    }
    text.push_str(rest);
    for (code, letter) in [
        ("&nbsp;", " "),
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&quot;", "\""),
        ("&#39;", "'"),
        ("&apos;", "'"),
        ("&amp;", "&"),
    ] {
        text = text.replace(code, letter);
    }
    let text = squeeze(&text);
    let short: String = text.chars().take(MAX_SUMMARY).collect();
    (!short.is_empty()).then(|| if short.len() < text.len() { format!("{short}…") } else { short })
}

/// "Carroll, Lewis" is for sorting, a reader wants "Lewis Carroll". Anything longer stays as it is.
fn natural(name: &str) -> String {
    match name.split_once(',') {
        Some((last, first)) if !first.contains(',') && !first.trim().is_empty() => {
            format!("{} {}", first.trim(), last.trim())
        }
        _ => name.trim().to_string(),
    }
}

fn type_name(kind: &str) -> String {
    kind.split(';').next().unwrap_or_default().trim().to_lowercase()
}

/// Only a file that can be taken for free right now: no shop, no library with a queue, no sample.
fn book_link(rel: &str, kind: &str, url: &str) -> Option<BookLink> {
    let free =
        rel.split_whitespace().any(|rel| rel == ACQUISITION || rel == "http://opds-spec.org/acquisition/open-access");
    let kind = type_name(kind);
    let (_, format) = TYPES.iter().find(|(name, _)| *name == kind).filter(|_| free)?;
    Some(BookLink { format, url: url.to_string() })
}

/// One file of every format, the best format first.
fn best(mut files: Vec<BookLink>) -> Vec<BookLink> {
    let place = |file: &BookLink| TYPES.iter().position(|(_, format)| *format == file.format);
    files.sort_by_key(place);
    files.dedup_by_key(|file| file.format);
    files
}

fn is_catalog(kind: &str) -> bool {
    ["application/atom+xml", "application/opds+json", "application/opds-publication+json"]
        .contains(&type_name(kind).as_str())
}

/// What a catalog has answered, xml or json.
pub fn read_feed(data: &[u8]) -> Result<Feed> {
    let text = String::from_utf8_lossy(data);
    let text = text.trim_start_matches('\u{feff}').trim_start();
    let feed = if text.starts_with('{') { read_json(text) } else { read_xml(text) };
    feed.ok_or_else(|| Error::new(400, "this address is not an OPDS catalog"))
}

fn children<'a>(node: Node<'a, 'a>, name: &'static str) -> impl Iterator<Item = Node<'a, 'a>> {
    node.children().filter(move |child| child.is_element() && child.tag_name().name() == name)
}

fn text_of(node: Node) -> String {
    node.descendants().filter(Node::is_text).filter_map(|part| part.text()).collect::<Vec<_>>().join(" ")
}

fn read_xml(text: &str) -> Option<Feed> {
    // a file with its own entities is refused, so a small one can't grow to gigabytes
    let document = Document::parse(text).ok()?;
    let root = document.root_element();
    if root.tag_name().name() == "entry" {
        // the page of one book
        let entry = xml_entry(root)?;
        return Some(Feed { title: entry.title.clone(), entries: vec![entry], ..Feed::default() });
    }
    if root.tag_name().name() != "feed" {
        return None;
    }
    let mut feed = Feed { title: children(root, "title").next().map(text_of).unwrap_or_default(), ..Feed::default() };
    feed.title = squeeze(&feed.title);
    for link in children(root, "link") {
        let (rel, kind) = (link.attribute("rel").unwrap_or_default(), link.attribute("type").unwrap_or_default());
        let Some(url) = link.attribute("href") else { continue };
        if rel == "next" {
            feed.next = Some(url.into());
        } else if rel == "search" && url.contains("{searchTerms}") {
            feed.search = Some(Searching::Template(url.into()));
        } else if rel == "search" && feed.search.is_none() && type_name(kind).contains("opensearch") {
            feed.search = Some(Searching::Description(url.into()));
        }
    }
    feed.entries = children(root, "entry").filter_map(xml_entry).take(MAX_ENTRIES).collect();
    Some(feed)
}

fn xml_entry(entry: Node) -> Option<Entry> {
    let mut found = Entry { title: some(&text_of(children(entry, "title").next()?))?, ..Entry::default() };
    let authors = children(entry, "author").filter_map(|author| children(author, "name").next()).map(text_of);
    found.author = some(&authors.map(|name| natural(&squeeze(&name))).collect::<Vec<_>>().join(", "));
    let about = children(entry, "summary").chain(children(entry, "content"));
    found.summary = about.filter_map(|about| words_of(&text_of(about))).next();

    let mut files = Vec::new();
    for link in children(entry, "link") {
        let (rel, kind) = (link.attribute("rel").unwrap_or_default(), link.attribute("type").unwrap_or_default());
        let Some(url) = link.attribute("href") else { continue };
        if rel == THUMBNAIL || (rel == IMAGE && found.cover.is_none()) {
            found.cover = Some(url.into());
        } else if let Some(file) = book_link(rel, kind, url) {
            files.push(file);
        } else if is_catalog(kind) && found.open.is_none() && !["related", "self", "start", "up"].contains(&rel) {
            found.open = Some(url.into());
        }
    }
    found.files = best(files);
    // an entry that leads nowhere (only a shop, only a page for a browser) would be a button without use
    if !found.files.is_empty() {
        found.open = None;
    }
    (found.open.is_some() || !found.files.is_empty()).then_some(found)
}

/// In json "rel" is one word or a list of them.
fn rels(link: &Value) -> String {
    match &link["rel"] {
        Value::Array(all) => all.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" "),
        one => one.as_str().unwrap_or_default().to_string(),
    }
}

/// A name in json can be a text or { "en": text, "fr": text }.
fn json_name(value: &Value) -> String {
    let name = value.as_str().or_else(|| value.as_object()?.values().next()?.as_str());
    squeeze(name.unwrap_or_default())
}

fn json_author(value: &Value) -> String {
    match value {
        Value::Array(all) => all.iter().map(json_author).filter(|name| !name.is_empty()).collect::<Vec<_>>().join(", "),
        Value::Object(author) if author.contains_key("name") => json_name(&author["name"]),
        other => json_name(other),
    }
}

fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn read_json(text: &str) -> Option<Feed> {
    let page: Value = serde_json::from_str(text).ok()?;
    let title = json_name(&page["metadata"]["title"]);
    if title.is_empty() {
        return None;
    }
    let mut feed = Feed { title, ..Feed::default() };
    for link in list(&page["links"]) {
        let Some(url) = link["href"].as_str() else { continue };
        let rel = rels(link);
        if rel.split(' ').any(|rel| rel == "next") {
            feed.next = Some(url.into());
        } else if rel.split(' ').any(|rel| rel == "search") && url.contains('{') {
            feed.search = Some(Searching::Template(url.into()));
        }
    }
    // a page can hold groups, and every group its own lists and books
    for part in std::iter::once(&page).chain(list(&page["groups"])) {
        for link in list(&part["navigation"]) {
            if let (Some(url), Some(title)) = (link["href"].as_str(), some(&json_name(&link["title"]))) {
                feed.entries.push(Entry { title, open: Some(url.into()), ..Entry::default() });
            }
        }
        feed.entries.extend(list(&part["publications"]).filter_map(json_book));
    }
    if page["publications"].is_null() && page["navigation"].is_null() && page["groups"].is_null() {
        feed.entries.extend(json_book(&page)); // the page of one book
    }
    feed.entries.truncate(MAX_ENTRIES);
    Some(feed)
}

fn json_book(book: &Value) -> Option<Entry> {
    let about = &book["metadata"];
    let links = || list(&book["links"]).filter_map(|link| Some((link, link["href"].as_str()?)));
    let kind = |link: &Value| link["type"].as_str().unwrap_or_default().to_string();
    let files = best(links().filter_map(|(link, url)| book_link(&rels(link), &kind(link), url)).collect());
    let open = links().find(|(link, _)| files.is_empty() && rels(link) != "related" && is_catalog(&kind(link)));
    let open = open.map(|(_, url)| url.to_string());
    if files.is_empty() && open.is_none() {
        return None;
    }
    let covers = || list(&book["images"]).filter_map(|image| Some((image["width"].as_u64(), image["href"].as_str()?)));
    // big enough for a card, and not more
    let cover = covers().filter(|(width, _)| width.is_some_and(|width| width >= 200)).min_by_key(|(width, _)| *width);
    Some(Entry {
        title: some(&json_name(&about["title"]))?,
        author: some(&json_author(&about["author"])),
        summary: about["description"].as_str().and_then(words_of),
        cover: cover.or_else(|| covers().next()).map(|(_, url)| url.to_string()),
        open,
        files,
    })
}

/// The address for a search out of an OpenSearch file: the one that answers with a catalog and not with a web page.
pub fn search_template(data: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(data);
    let document = Document::parse(text.trim_start_matches('\u{feff}').trim_start()).ok()?;
    let root = document.root_element();
    children(root, "Url")
        .filter(|url| url.attribute("type").is_some_and(is_catalog))
        .filter_map(|url| url.attribute("template"))
        .find(|url| url.contains("{searchTerms}"))
        .map(Into::into)
}

/// Puts the words into the address. `words` are already encoded. Other places in it are optional, they go away.
pub fn fill_template(template: &str, words: &str) -> String {
    let mut address = String::new();
    let mut rest = template;
    while let Some(start) = rest.find('{') {
        address.push_str(&rest[..start]);
        rest = &rest[start..];
        let Some(end) = rest.find('}') else { break };
        let name = &rest[1..end];
        match name.strip_prefix(['?', '&']) {
            // {?query,title}: the first one is the common search
            Some(names) => {
                let first =
                    names.split(',').find(|name| *name == "query").unwrap_or(names.split(',').next().unwrap_or(names));
                address.push_str(&format!("{}{first}={words}", &name[..1]));
            }
            None if ["searchTerms", "searchTerms?", "query"].contains(&name) => address.push_str(words),
            None => {}
        }
        rest = &rest[end + 1..];
    }
    address + rest
}

fn to_catalog(row: &Row) -> rusqlite::Result<Catalog> {
    Ok(Catalog { id: row.get(0)?, title: row.get(1)?, url: row.get(2)?, user: row.get(3)?, password: row.get(4)? })
}

impl Library {
    pub fn catalogs(&self) -> Result<Vec<Catalog>> {
        let mut all = self.db.prepare("SELECT id, title, url, user, password FROM catalogs ORDER BY added_at, id")?;
        Ok(all.query_map([], to_catalog)?.collect::<rusqlite::Result<_>>()?)
    }

    pub fn catalog(&self, id: &str) -> Result<Catalog> {
        let sql = "SELECT id, title, url, user, password FROM catalogs WHERE id = ?1";
        self.db.query_row(sql, [id], to_catalog).optional()?.ok_or_else(|| Error::new(404, "this catalog was deleted"))
    }

    /// The same address again = a new title and password for it.
    pub fn add_catalog(
        &mut self,
        title: &str,
        url: &str,
        user: Option<&str>,
        password: Option<&str>,
    ) -> Result<Catalog> {
        let title = some(title).unwrap_or_else(|| url.to_string());
        let id: String = self.db.query_row(
            "INSERT INTO catalogs (id, title, url, user, password, added_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT (url) DO UPDATE SET title = excluded.title, user = excluded.user, password = excluded.password
             RETURNING id",
            params![Uuid::new_v4().to_string(), title, url, user, password, now()],
            |row| row.get(0),
        )?;
        self.catalog(&id)
    }

    pub fn delete_catalog(&mut self, id: &str) -> Result<()> {
        self.db.execute("DELETE FROM catalogs WHERE id = ?1", [id])?;
        Ok(())
    }
}
