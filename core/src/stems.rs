// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Cuts a text into words and leaves only the part that doesn't change: читал, читала, читать -> чита.
use rust_stemmers::{Algorithm, Stemmer};
use std::collections::HashMap;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;
use unicode_segmentation::UnicodeSegmentation;

/// 圖書館, 図書館 and 图书馆 are one word: every sign is changed to the simplified one.
static HAN: LazyLock<HashMap<char, char>> = LazyLock::new(|| {
    let lines = include_str!("han.txt").lines().filter(|line| !line.starts_with('#'));
    let pairs = lines.flat_map(str::split_whitespace);
    pairs.filter_map(|pair| pair.chars().next().zip(pair.chars().nth(1))).collect()
});

pub(crate) struct Token {
    pub stem: String,
    pub start: usize,
    pub end: usize,
}

/// `lang` is a tag like "ru" or "en-GB". Words of an unknown language stay as they are.
pub(crate) fn tokens(text: &str, lang: &str) -> Vec<Token> {
    let lang = main_part(lang);
    let rule = Rule::of(&lang);
    let mut tokens: Vec<Token> = Vec::new();
    let mut half = None; // the first half of a word that was divided at the end of a line, only in pdf and djvu
    let mut words = text.unicode_word_indices().peekable();
    while let Some((start, word)) = words.next() {
        let end = start + word.len();
        if word.chars().all(is_hangul) || word.chars().all(is_katakana) {
            // 도서관에서 = in the library. there are no spaces before the endings, so every sign is a word.
            // the same with スマートフォン, 図 and other signs are cut by unicode_word_indices itself
            for (at, sign) in word.grapheme_indices(true) {
                let start = start + at;
                tokens.push(Token { stem: rule.stem(sign, &lang), start, end: start + sign.len() });
            }
            continue;
        }
        if let Some(&(next, after)) = words.peek()
            && half.is_none()
            && text[end..next].strip_prefix('-').is_some_and(|gap| !gap.is_empty() && gap.trim().is_empty())
            && after.starts_with(char::is_lowercase)
        {
            half = Some((start, word));
            continue;
        }
        let (start, word) = match half.take() {
            Some((start, first)) => (start, format!("{first}{word}")),
            None => (start, word.to_string()),
        };
        tokens.push(Token { stem: rule.stem(&word, &lang), start, end });
    }
    tokens
}

/// en-GB -> en
fn main_part(lang: &str) -> String {
    lang.split(['-', '_']).next().unwrap_or_default().to_lowercase()
}

/// A word of this language is found by its beginning, there is no better rule.
pub(crate) fn drops_endings(lang: &str) -> bool {
    matches!(Rule::of(&main_part(lang)), Rule::FirstLetters)
}

fn is_hangul(sign: char) -> bool {
    ('\u{AC00}'..='\u{D7A3}').contains(&sign)
}

/// Also the narrow ones: ｽﾏｰﾄ.
fn is_katakana(sign: char) -> bool {
    matches!(sign, '\u{30A0}'..='\u{30FF}' | '\u{3099}' | '\u{309A}' | '\u{FF66}'..='\u{FF9F}')
}

enum Rule {
    Snowball(Stemmer),
    /// There is no stemmer for Kazakh. The endings are long and many, the beginning almost never changes.
    FirstLetters,
    Whole,
}

impl Rule {
    fn of(lang: &str) -> Rule {
        use Algorithm::*;
        Rule::Snowball(Stemmer::create(match lang {
            "ar" => Arabic,
            "ca" => Catalan,
            "cs" => Czech,
            "da" => Danish,
            "de" => German,
            "el" => Greek,
            "en" => English,
            "eo" => Esperanto,
            "es" => Spanish,
            "et" => Estonian,
            "eu" => Basque,
            "fa" => Persian,
            "fi" => Finnish,
            "fr" => French,
            "ga" => Irish,
            "hi" => Hindi,
            "hu" => Hungarian,
            "hy" => Armenian,
            "id" => Indonesian,
            "it" => Italian,
            "lt" => Lithuanian,
            "ne" => Nepali,
            "nl" => Dutch,
            "no" | "nb" | "nn" => Norwegian,
            "pl" => Polish,
            "pt" => Portuguese,
            "ro" => Romanian,
            "ru" => Russian,
            "sr" => Serbian,
            "sv" => Swedish,
            "ta" => Tamil,
            "tr" => Turkish,
            "uk" => Ukrainian,
            "yi" => Yiddish,
            "kk" | "ky" | "tt" | "ba" | "uz" | "az" | "tk" | "ug" => return Rule::FirstLetters,
            _ => return Rule::Whole,
        }))
    }

    fn stem(&self, word: &str, lang: &str) -> String {
        let word = match lang {
            "tr" | "az" => word.replace('I', "ı").replace('İ', "i"),
            _ => word.replace('’', "'"),
        };
        // without soft hyphens, stress marks (за́мок) and vowels that Arabic and Hebrew usually don't write
        let word: String = word
            .chars()
            .flat_map(|c| {
                let other_width = matches!(c, '\u{FF01}'..='\u{FFEF}'); // ＡＢＣ and ｶﾅ
                std::iter::once(c).nfkc().filter(move |_| other_width).chain((!other_width).then_some(c))
            })
            .collect::<String>()
            .to_lowercase()
            .nfc()
            .filter(|c| !matches!(c, '\u{AD}' | '\u{300}'..='\u{36F}' | '\u{591}'..='\u{5C7}' | '\u{64B}'..='\u{652}' | '\u{670}'))
            .map(|c| if c == 'ё' { 'е' } else { HAN.get(&c).copied().unwrap_or(c) })
            .collect();
        let stem = match self {
            Rule::Snowball(stemmer) => stemmer.stem(&word).into_owned(),
            Rule::FirstLetters => word.chars().take(5).collect(),
            Rule::Whole => word,
        };
        if lang == "vi" {
            return stem; // there the marks make another word
        }
        // cafe finds café. not for other letters: й and и are different
        let plain = |c: char| matches!(c, '\u{C0}'..='\u{3FF}' | '\u{1E00}'..='\u{1FFF}');
        if !stem.contains(plain) {
            return stem;
        }
        stem.chars()
            .flat_map(|c| {
                let marks = plain(c);
                std::iter::once(c).nfd().filter(move |c| !marks || !matches!(c, '\u{300}'..='\u{36F}'))
            })
            .nfc()
            .collect()
    }
}
