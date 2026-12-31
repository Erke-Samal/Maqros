// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::*;
use maqros_core::Draft;

const ID: &str = "0b9f6d0e-5c4f-4b0e-9d3c-1f2a3b4c5d6e";

fn draft(title: &str) -> Draft {
    Draft {
        id: ID.into(),
        kind: "story".into(),
        title: title.into(),
        author: String::new(),
        body: r#"{"type":"doc"}"#.into(),
        start: "It was a dark night".into(),
        words: 5,
        book_id: None,
        updated_at: 0,
    }
}

#[test]
fn a_text_is_saved_again_and_again() {
    let (_dir, mut library) = empty();
    library.save_draft(&draft("Night")).unwrap();
    library.save_draft(&draft("A dark night")).unwrap();
    let list = library.drafts().unwrap();
    assert_eq!((list.len(), list[0].title.as_str(), list[0].body.as_str()), (1, "A dark night", ""));
    assert_eq!(library.draft(ID).unwrap().body, r#"{"type":"doc"}"#);

    library.delete_draft(ID).unwrap();
    assert!(library.drafts().unwrap().is_empty());
    assert_eq!(status(library.draft(ID)), 404);
    assert_eq!(status(library.save_draft(&draft("Night"))), 404); // a late save does not bring it back
}

#[test]
fn a_wrong_text_is_refused() {
    let (_dir, mut library) = empty();
    let good = draft("Night");
    for wrong in [
        Draft { id: "../night".into(), ..good.clone() },
        Draft { kind: "virus".into(), ..good.clone() },
        Draft { title: "a".repeat(301), ..good.clone() },
        Draft { body: "[]".into(), ..good.clone() },
        Draft { body: "{".into(), ..good.clone() },
        Draft { book_id: Some("x".into()), ..good },
    ] {
        assert_eq!(status(library.save_draft(&wrong)), 400);
    }
}
