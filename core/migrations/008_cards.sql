-- a note with a question comes again like a word. the quote and the comment are the answer
ALTER TABLE notes ADD COLUMN question TEXT;

CREATE TABLE note_reviews (
  id          TEXT PRIMARY KEY,
  note_id     TEXT NOT NULL REFERENCES notes(id),
  day         TEXT NOT NULL,
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
  reviewed_at INTEGER NOT NULL
) STRICT;
CREATE INDEX note_reviews_note ON note_reviews(note_id, reviewed_at);

-- two notes that belong together, also from different books. it has no direction, so the smaller id is first
CREATE TABLE note_links (
  one        TEXT NOT NULL REFERENCES notes(id),
  other      TEXT NOT NULL REFERENCES notes(id),
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY (one, other),
  CHECK (one < other)
) STRICT;
CREATE INDEX note_links_other ON note_links(other);
