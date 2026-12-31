// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use maqros_core::{Library, Translation};

#[test]
fn a_text_is_translated_once_for_every_language() {
    let dir = tempfile::tempdir().unwrap();
    let mut library = Library::open(dir.path()).unwrap();
    let texts = ["Good day".to_string(), "Good night".to_string()];
    let russian = Translation { text: "Добрый день".into(), lang: "en".into() };
    library.keep_translations(&[(texts[0].clone(), russian.clone())], "ru").unwrap();
    assert_eq!(library.translations(&texts, "ru").unwrap(), [Some(russian), None]);
    assert_eq!(library.translations(&texts, "kk").unwrap(), [None, None]);
}

#[test]
fn the_key_is_one_word_and_can_be_forgotten() {
    let dir = tempfile::tempdir().unwrap();
    let mut library = Library::open(dir.path()).unwrap();
    assert_eq!(library.translator_key().unwrap(), None);
    for bad in ["", " ", "a b", "a\r\nHost: b", "ключ"] {
        assert!(library.set_translator_key(Some(bad)).is_err(), "{bad:?}");
    }
    library.set_translator_key(Some(" one:fx\n")).unwrap();
    library.set_translator_key(Some("two")).unwrap();
    assert_eq!(library.translator_key().unwrap().as_deref(), Some("two"));
    library.set_translator_key(None).unwrap();
    assert_eq!(library.translator_key().unwrap(), None);
}
