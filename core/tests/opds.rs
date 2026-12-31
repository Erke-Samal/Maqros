// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use maqros_core::{Library, Searching, fill_template, read_feed, search_template};

const FEED: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dcterms="http://purl.org/dc/terms/">
  <title>Test
    library</title>
  <link rel="search" type="application/opensearchdescription+xml" href="/search.xml"/>
  <link rel="next" type="application/atom+xml;profile=opds-catalog" href="/list?page=2&amp;q=a"/>
  <entry><title>New books</title><content type="text">Everything &lt;b&gt;new&lt;/b&gt;, 1 &lt; 2</content>
    <link rel="subsection" type="application/atom+xml;profile=opds-catalog" href="new.atom"/></entry>
  <entry><title>Alice</title><author><name>Carroll, Lewis</name></author><author><name>John Tenniel</name></author>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>A girl</p><p>and a rabbit.</p></div></content>
    <link rel="http://opds-spec.org/image" type="image/jpeg" href="/big.jpg"/>
    <link rel="http://opds-spec.org/image/thumbnail" type="image/jpeg" href="/small.jpg"/>
    <link rel="http://opds-spec.org/acquisition" type="application/pdf" href="/a.pdf"/>
    <link rel="http://opds-spec.org/acquisition/open-access" type="application/epub+zip" href="/a.epub"/>
    <link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/old.epub"/>
    <link rel="related" type="application/atom+xml;profile=opds-catalog" href="/more"/></entry>
  <entry><title>From a shop</title>
    <link rel="http://opds-spec.org/acquisition/buy" type="application/epub+zip" href="/buy"/></entry>
</feed>"#;

#[test]
fn a_catalog_in_xml() {
    let feed = read_feed(FEED.as_bytes()).unwrap();
    assert_eq!(feed.title, "Test library");
    assert_eq!(feed.next.as_deref(), Some("/list?page=2&q=a"));
    assert_eq!(feed.search, Some(Searching::Description("/search.xml".into())));
    assert_eq!(feed.entries.len(), 2, "a book from a shop can't be taken");

    let list = &feed.entries[0];
    assert_eq!((list.open.as_deref(), list.summary.as_deref()), (Some("new.atom"), Some("Everything new , 1 < 2")));
    let book = &feed.entries[1];
    assert_eq!(book.author.as_deref(), Some("Lewis Carroll, John Tenniel"));
    assert_eq!(book.summary.as_deref(), Some("A girl and a rabbit."));
    assert_eq!(book.cover.as_deref(), Some("/small.jpg"));
    assert_eq!(book.open, None);
    let files: Vec<_> = book.files.iter().map(|file| (file.format, file.url.as_str())).collect();
    assert_eq!(files, [("epub", "/a.epub"), ("pdf", "/a.pdf")]);
}

#[test]
fn a_catalog_in_json() {
    let feed = read_feed(
        r#"{ "metadata": { "title": "Shelf" },
          "links": [{ "rel": "search", "href": "/find{?query,title}", "templated": true }, { "rel": ["next"], "href": "?page=2" }],
          "navigation": [{ "title": "New", "href": "/new", "type": "application/opds+json" }],
          "groups": [{ "metadata": { "title": "G" }, "publications": [{
            "metadata": { "title": { "en": "Moby-Dick" }, "author": [{ "name": "Herman Melville" }, "Other"], "description": "<p>Whale</p>" },
            "images": [{ "href": "/1400.jpg", "width": 1400 }, { "href": "/100.jpg", "width": 100 }, { "href": "/300.jpg", "width": 300 }],
            "links": [{ "rel": "http://opds-spec.org/acquisition/open-access", "href": "/m.epub", "type": "application/epub+zip" }] }] }] }"#
            .as_bytes(),
    )
    .unwrap();
    assert_eq!((feed.title.as_str(), feed.next.as_deref()), ("Shelf", Some("?page=2")));
    assert_eq!(feed.entries[0].open.as_deref(), Some("/new"));
    let book = &feed.entries[1];
    assert_eq!((book.title.as_str(), book.author.as_deref()), ("Moby-Dick", Some("Herman Melville, Other")));
    assert_eq!((book.summary.as_deref(), book.cover.as_deref()), (Some("Whale"), Some("/300.jpg")));
    let Some(Searching::Template(template)) = feed.search else { panic!("no search") };
    assert_eq!(fill_template(&template, "a%20b"), "/find?query=a%20b");
}

#[test]
fn other_answers_are_refused() {
    for text in ["", "<html><body>404</body></html>", "{}", "[1]", "{\"a\":", "hello", "<feed>"] {
        assert_eq!(read_feed(text.as_bytes()).unwrap_err().status, 400, "{text}");
    }
    // a small file that grows to gigabytes
    let bomb = r#"<!DOCTYPE feed [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;">]><feed><title>&b;</title></feed>"#;
    assert!(read_feed(bomb.as_bytes()).is_err());
}

#[test]
fn the_address_of_a_search() {
    let file = r#"<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">
      <Url type="text/html" template="/html?q={searchTerms}"/>
      <Url type="application/atom+xml" template="/opds?q={searchTerms}&amp;n={count?}&amp;p={startPage?}"/></OpenSearchDescription>"#;
    let template = search_template(file.as_bytes()).unwrap();
    assert_eq!(fill_template(&template, "%D0%B0"), "/opds?q=%D0%B0&n=&p=");
    assert_eq!(search_template(b"<html/>"), None);
    assert_eq!(fill_template("/a{b", "c"), "/a{b");
}

#[test]
fn the_catalogs_of_the_reader() {
    let dir = tempfile::tempdir().unwrap();
    let mut library = Library::open(dir.path()).unwrap();
    let first = library.add_catalog(" My  books ", "https://a.example/opds", None, None).unwrap();
    let same = library.add_catalog("", "https://a.example/opds", Some("me"), Some("secret")).unwrap();
    assert_eq!(first.title, "My books");
    assert_eq!((same.id.as_str(), same.title.as_str()), (first.id.as_str(), "https://a.example/opds"));
    assert_eq!(library.catalogs().unwrap(), std::slice::from_ref(&same));
    assert!(!serde_json::to_string(&same).unwrap().contains("secret"), "the page does not get the password");
    library.delete_catalog(&first.id).unwrap();
    assert_eq!(library.catalog(&first.id).unwrap_err().status, 404);
}
