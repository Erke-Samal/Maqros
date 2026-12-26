-- times are milliseconds, UTC. deleted_at = deleted, the row stays so that other devices delete it too

CREATE TABLE books (
  id         TEXT PRIMARY KEY,            -- made from sha256, so it is the same on every device
  sha256     TEXT NOT NULL UNIQUE,
  file_name  TEXT NOT NULL,               -- as it was called before
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  author     TEXT,
  format     TEXT NOT NULL CHECK (format IN ('epub', 'pdf', 'djvu', 'fb2', 'fbz', 'mobi', 'cbz')),
  size_bytes INTEGER NOT NULL,
  favorite   INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  has_cover  INTEGER NOT NULL DEFAULT 0 CHECK (has_cover IN (0, 1)),
  anki_deck  INTEGER,                     -- only for books from the old database, others get it from sha256
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;

-- where I stopped. every device writes only its own rows, the newest one wins
CREATE TABLE reading_state (
  book_id    TEXT NOT NULL REFERENCES books(id),
  device_id  TEXT NOT NULL,
  position   TEXT NOT NULL,               -- EPUB CFI
  progress   REAL NOT NULL CHECK (progress BETWEEN 0 AND 1),
  opened_at  INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (book_id, device_id)
) STRICT;

-- bookmark = a place, highlight = a quote + maybe a comment, thought = just text (book is optional)
CREATE TABLE notes (
  id         TEXT PRIMARY KEY,
  book_id    TEXT REFERENCES books(id),
  kind       TEXT NOT NULL CHECK (kind IN ('bookmark', 'highlight', 'thought')),
  position   TEXT,
  page       INTEGER,                     -- pdf and djvu
  chapter    TEXT,
  quote      TEXT,
  prefix     TEXT,                        -- a few letters before and after the quote:
  suffix     TEXT,                        -- they find it when the position is broken
  text       TEXT,
  color      TEXT NOT NULL DEFAULT 'yellow' CHECK (color IN ('yellow', 'green', 'blue', 'pink')),
  anki_guid  TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  CHECK (kind = 'thought' OR (book_id IS NOT NULL AND position IS NOT NULL)),
  CHECK (kind <> 'highlight' OR quote IS NOT NULL),
  CHECK (kind <> 'thought' OR text IS NOT NULL)
) STRICT;
CREATE INDEX notes_book ON notes(book_id);

-- words to learn. the book can be deleted, the word stays
CREATE TABLE words (
  id          TEXT PRIMARY KEY,
  book_id     TEXT REFERENCES books(id),
  word        TEXT NOT NULL CHECK (length(word) BETWEEN 1 AND 100),
  word_key    TEXT NOT NULL,              -- small letters. made in Rust: lower() of SQLite knows only English
  lang        TEXT NOT NULL DEFAULT '',   -- 'en', '' = unknown
  translation TEXT,
  sentence    TEXT,
  position    TEXT,
  anki_guid   TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER
) STRICT;
CREATE UNIQUE INDEX words_once ON words(lang, word_key) WHERE deleted_at IS NULL;
CREATE INDEX words_book ON words(book_id);

-- how long I read: one row = one book on one day on one device
CREATE TABLE reading_days (
  book_id   TEXT NOT NULL REFERENCES books(id),
  day       TEXT NOT NULL,                -- the reader's own date, 2026-12-27
  device_id TEXT NOT NULL,
  seconds   INTEGER NOT NULL CHECK (seconds > 0),
  PRIMARY KEY (book_id, day, device_id)
) STRICT;

-- a key that starts with 'local.' is only for this device
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
