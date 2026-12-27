-- every answer in "Review", never changed. when a word comes again is counted from them (core/src/review.rs),
-- so the answers of two devices can simply be put together
CREATE TABLE reviews (
  id          TEXT PRIMARY KEY,
  word_id     TEXT NOT NULL REFERENCES words(id),
  day         TEXT NOT NULL,              -- the reader's own date, 2026-12-27
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4), -- again, hard, good, easy
  reviewed_at INTEGER NOT NULL
) STRICT;
CREATE INDEX reviews_word ON reviews(word_id, reviewed_at);
