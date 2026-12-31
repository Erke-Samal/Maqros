// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! DeepL with the key of the reader. Only the paragraphs that the reader wants to see in another language go there.
use maqros_core::{Error, Result, Translation};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::time::Duration;
use ureq::http::Response;
use ureq::{Agent, Body};

/// The limits of one request: 50 texts and 128 KB.
const MANY: usize = 50;
const LONG: usize = 60_000;
/// Letters of the paragraphs around.
const CONTEXT: usize = 6000;
const MAX_ANSWER: u64 = 5 * 1024 * 1024;

/// How many letters of this month are used.
#[derive(Serialize, Deserialize)]
pub struct Usage {
    #[serde(rename(deserialize = "character_count"))]
    used: u64,
    #[serde(rename(deserialize = "character_limit"))]
    limit: u64,
}

#[derive(Deserialize)]
struct Answer {
    translations: Vec<Translated>,
}

#[derive(Deserialize)]
struct Translated {
    text: String,
    #[serde(default)]
    detected_source_language: String,
}

/// Parts of the texts that fit into one request.
fn parts(texts: &[String]) -> Vec<&[String]> {
    let mut parts = Vec::new();
    let (mut from, mut size) = (0, 0);
    for (at, text) in texts.iter().enumerate() {
        if at > from && (at - from == MANY || size + text.len() > LONG) {
            parts.push(&texts[from..at]);
            (from, size) = (at, 0);
        }
        size += text.len();
    }
    if from < texts.len() {
        parts.push(&texts[from..]);
    }
    parts
}

/// DeepL translates every paragraph alone. With the paragraphs around it understands names, "he" and "she",
/// and it does not count these letters. Only texts of the same question are given, so nothing more goes out.
fn around(texts: &[String], from: usize, to: usize) -> String {
    if texts.len() < 2 {
        return String::new();
    }
    texts[from.saturating_sub(2)..to].join("\n").chars().take(CONTEXT).collect()
}

fn is_code(lang: &str) -> bool {
    (2..=3).contains(&lang.len()) && lang.bytes().all(|letter| letter.is_ascii_lowercase())
}

pub struct Translator {
    agent: Agent,
    /// The tests have their own translator.
    test: Option<String>,
}

impl Translator {
    pub fn new() -> Self {
        let agent = Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(0) // the key goes to one site only
            .user_agent("Maqros")
            .timeout_connect(Some(Duration::from_secs(15)))
            .timeout_global(Some(Duration::from_secs(40)))
            .build();
        Translator { agent: agent.into(), test: std::env::var("MAQROS_TEST_DEEPL").ok() }
    }

    /// Free keys end with ":fx" and have their own address.
    fn address(&self, key: &str, path: &str) -> String {
        let home = if key.ends_with(":fx") { "https://api-free.deepl.com" } else { "https://api.deepl.com" };
        format!("{}{path}", self.test.as_deref().unwrap_or(home))
    }

    /// A busy translator is asked once more.
    fn ask(&self, send: impl Fn(&Agent) -> std::result::Result<Response<Body>, ureq::Error>) -> Result<Vec<u8>> {
        let mut again = true;
        loop {
            let answer = send(&self.agent).map_err(|_| Error::new(502, "the translation service does not answer"))?;
            let status = answer.status().as_u16();
            if again && (status == 429 || status >= 500) {
                again = false;
                std::thread::sleep(Duration::from_millis(1500));
                continue;
            }
            return match status {
                200 => answer
                    .into_body()
                    .into_with_config()
                    .limit(MAX_ANSWER)
                    .read_to_vec()
                    .map_err(|_| Error::new(502, "the translation service does not answer")),
                400 => Err(Error::new(400, "this language is not supported by the translator")),
                403 => Err(Error::new(403, "DeepL does not know this key")),
                456 => Err(Error::new(429, "all letters of your DeepL plan are used")),
                429 | 529 => Err(Error::new(429, "the translation limit is used up, try later")),
                _ => Err(Error::new(502, "the translation service refused the request")),
            };
        }
    }

    pub fn usage(&self, key: &str) -> Result<Usage> {
        let url = self.address(key, "/v2/usage");
        let answer =
            self.ask(|agent| agent.get(&url).header("Authorization", format!("DeepL-Auth-Key {key}")).call())?;
        serde_json::from_slice(&answer).map_err(|_| Error::new(502, "the translation service refused the request"))
    }

    /// `done` gets every part as soon as it is there: it is paid for already, even if the next one fails.
    /// A `from` that is not a language = the translator finds it out.
    pub fn translate(
        &self,
        key: &str,
        texts: &[String],
        from: &str,
        to: &str,
        mut done: impl FnMut(Vec<(String, Translation)>) -> Result<()>,
    ) -> Result<()> {
        if !is_code(to) {
            return Err(Error::new(400, "this language is not supported by the translator"));
        }
        let url = self.address(key, "/v2/translate");
        let mut end = 0;
        for part in parts(texts) {
            let start = end;
            end += part.len();
            let mut question = json!({
                "text": part, "target_lang": to.to_uppercase(),
                "model_type": "prefer_quality_optimized", "preserve_formatting": true,
            });
            let context = around(texts, start, end);
            if !context.is_empty() {
                question["context"] = context.into();
            }
            if is_code(from) {
                question["source_lang"] = from.to_uppercase().into();
            }
            let question = question.to_string();
            let answer = self.ask(|agent| {
                agent
                    .post(&url)
                    .header("Authorization", format!("DeepL-Auth-Key {key}"))
                    .header("Content-Type", "application/json")
                    .send(&question)
            })?;
            let answer: Answer = serde_json::from_slice(&answer)
                .ok()
                .filter(|answer: &Answer| answer.translations.len() == part.len())
                .ok_or_else(|| Error::new(502, "the translation service refused the request"))?;
            let translated = answer.translations.into_iter().map(|one| {
                let lang = one.detected_source_language.split('-').next().unwrap_or_default().to_lowercase();
                Translation { text: one.text, lang }
            });
            done(part.iter().cloned().zip(translated).collect())?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::{LONG, MANY, Translator, around, parts};

    #[test]
    fn a_long_chapter_goes_in_parts() {
        let sizes = |texts: &[String]| parts(texts).iter().map(|part| part.len()).collect::<Vec<_>>();
        assert!(sizes(&[]).is_empty());
        assert_eq!(sizes(&vec!["a".to_string(); MANY * 2 + 1]), [MANY, MANY, 1]);
        let long = "a".repeat(LONG - 1);
        assert_eq!(sizes(&[long.clone(), "ab".into(), "c".into(), long.repeat(2), "d".into()]), [1, 2, 1, 1]);
    }

    #[test]
    fn a_part_knows_its_neighbours() {
        let texts: Vec<String> = ["a", "b", "c", "d", "e"].map(String::from).into();
        assert_eq!(around(&texts, 0, 2), "a\nb");
        assert_eq!(around(&texts, 3, 4), "b\nc\nd");
        assert_eq!(around(&texts[..1], 0, 1), "");
    }

    #[test]
    fn a_free_key_has_its_own_address() {
        let translator = Translator { agent: ureq::Agent::new_with_defaults(), test: None };
        assert_eq!(translator.address("a:fx", "/v2/usage"), "https://api-free.deepl.com/v2/usage");
        assert_eq!(translator.address("a", "/v2/usage"), "https://api.deepl.com/v2/usage");
    }
}
