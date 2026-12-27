// SPDX-License-Identifier: AGPL-3.0-or-later
//! The words come again just before they are forgotten. The days are counted by FSRS, the same method as in Anki.
use crate::db::{Library, now};
use crate::stats::BAD_DAY;
use crate::{Error, Result, Word};
use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use rs_fsrs::{Card, FSRS, Rating, State};
use rusqlite::params;
use serde::Serialize;
use std::collections::HashMap;
use uuid::Uuid;

/// Hundreds of saved words must not come on one day.
const NEW_A_DAY: usize = 20;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCard {
    pub word: Word,
    pub is_new: bool,
    /// In how many days the word comes again after "again", "hard", "good" and "easy". 0 = today once more.
    pub days: [i64; 4],
}

// only whole days: an answer in the evening and the next one in the morning are a day apart
fn start_of(day: &str) -> Result<DateTime<Utc>> {
    let day = NaiveDate::parse_from_str(day, "%Y-%m-%d").map_err(|_| Error::field("today", BAD_DAY))?;
    Ok(day.and_time(NaiveTime::MIN).and_utc())
}

fn rating(number: u8) -> Result<Rating> {
    Rating::iter().copied().find(|rating| *rating as u8 == number).ok_or_else(|| Error::field("rating", "from 1 to 4"))
}

/// All answers about one word: (day, rating), the oldest first.
type Answers = Vec<(String, u8)>;

fn card(answers: &Answers) -> Result<Card> {
    let mut card = Card::default();
    for (day, number) in answers {
        let day = start_of(day)?.max(card.last_review); // the clock of a computer can go back
        card = FSRS::default().next(card, day, rating(*number)?).card;
    }
    Ok(card)
}

/// None = not today.
fn for_today(word: Word, card: Card, today: DateTime<Utc>) -> Option<ReviewCard> {
    let is_new = card.state == State::New;
    if !is_new && card.due.date_naive() > today.date_naive() {
        return None;
    }
    let today = today.max(card.last_review);
    let next = FSRS::default().repeat(card, today);
    let days = [Rating::Again, Rating::Hard, Rating::Good, Rating::Easy]
        .map(|rating| next.get(&rating).map_or(0, |next| (next.card.due.date_naive() - today.date_naive()).num_days()));
    Some(ReviewCard { word, is_new, days })
}

impl Library {
    /// First the words that wait the longest, then the new ones, the oldest first.
    pub fn words_to_review(&self, today: &str) -> Result<Vec<ReviewCard>> {
        if !self.is_today(today)? {
            return Err(Error::field("today", BAD_DAY));
        }
        let start = start_of(today)?;
        let mut answers: HashMap<String, Answers> = HashMap::new();
        // a word that was deleted and saved again, or saved on two devices, is one word with all its answers
        let mut rows = self.db.prepare_cached(
            "SELECT COALESCE(live.id, r.word_id), r.day, r.rating
             FROM reviews r JOIN words w ON w.id = r.word_id
             LEFT JOIN words live ON live.lang = w.lang AND live.word_key = w.word_key AND live.deleted_at IS NULL
             ORDER BY r.reviewed_at, r.rowid",
        )?;
        let mut rows = rows.query([])?;
        while let Some(row) = rows.next()? {
            answers.entry(row.get(0)?).or_default().push((row.get(1)?, row.get(2)?));
        }

        // a word that was deleted after its first answer still counts, so deleting does not give more new words
        let began = answers.values().filter(|answers| answers[0].0 == today).count();
        let mut new_left = NEW_A_DAY.saturating_sub(began);
        let mut due = Vec::new();
        let mut new = Vec::new();
        for word in self.words(None)?.into_iter().rev() {
            let Some(answers) = answers.get(&word.id) else {
                if new_left > 0 {
                    new_left -= 1;
                    new.extend(for_today(word, Card::default(), start));
                }
                continue;
            };
            let card = card(answers)?;
            let when = card.due;
            due.extend(for_today(word, card, start).map(|card| (when, card)));
        }
        due.sort_by_key(|(when, _)| *when);
        Ok(due.into_iter().map(|(_, card)| card).chain(new).collect())
    }

    /// None = the word is done for today, otherwise it comes once more.
    pub fn review_word(&mut self, id: &str, today: &str, number: u8) -> Result<Option<ReviewCard>> {
        if !self.is_today(today)? {
            return Err(Error::field("today", BAD_DAY));
        }
        rating(number)?;
        let word = self.word(id)?;
        self.db.execute(
            "INSERT INTO reviews (id, word_id, day, rating, reviewed_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![Uuid::new_v4().to_string(), id, today, number, now()],
        )?;
        let mut answers = self.db.prepare_cached(
            "SELECT r.day, r.rating
             FROM words this JOIN words w ON w.lang = this.lang AND w.word_key = this.word_key
             JOIN reviews r ON r.word_id = w.id
             WHERE this.id = ?1 ORDER BY r.reviewed_at, r.rowid",
        )?;
        let answers =
            answers.query_map([id], |row| Ok((row.get(0)?, row.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
        Ok(for_today(word, card(&answers)?, start_of(today)?))
    }
}
