-- Maqros. running this file deletes the old tables!
-- newer tables (words, translations) are in db/migrations, the server adds them by itself

DROP TABLE IF EXISTS migrations;
DROP TABLE IF EXISTS translations;
DROP TABLE IF EXISTS words;
DROP TABLE IF EXISTS reading_days;
DROP TABLE IF EXISTS notes;
DROP TABLE IF EXISTS ebook_parts;
DROP TABLE IF EXISTS ebooks;
DROP TABLE IF EXISTS users;

-- people who read
CREATE TABLE users (
  id         SERIAL PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  -- bcrypt hash, never the password itself. NULL = user without a password (can't log in)
  password_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- personal library: a book file the user uploaded to read. private, only the owner can open it
CREATE TABLE ebooks (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  author     TEXT,
  format     TEXT NOT NULL CHECK (format IN ('epub', 'pdf', 'djvu', 'fb2', 'fbz', 'mobi', 'cbz', 'cbr', 'cb7', 'cbt', 'docx', 'odt', 'rtf', 'chm', 'pdb', 'txt', 'md', 'html')),
  size_bytes INT NOT NULL,
  position   TEXT,                       -- where I stopped reading (EPUB CFI)
  progress   REAL NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 1),
  cover      BYTEA,                      -- small jpeg
  favorite   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- the file itself, cut into parts of 4 MB. own table: the list of books never loads megabytes,
-- and a book of 100 MB is read part by part, not all at once into memory
CREATE TABLE ebook_parts (
  ebook_id INT NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
  part     INT NOT NULL,                 -- 0, 1, 2 ...
  data     BYTEA NOT NULL,
  PRIMARY KEY (ebook_id, part)
);
-- books are already compressed, so postgres should not try it again
ALTER TABLE ebook_parts ALTER COLUMN data SET STORAGE EXTERNAL;

-- bookmark = a place, highlight = a quote + maybe a comment, thought = just text (book is optional)
CREATE TABLE notes (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ebook_id   INT REFERENCES ebooks(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('bookmark', 'highlight', 'thought')),
  position   TEXT,
  chapter    TEXT,
  quote      TEXT,
  text       TEXT,
  color      TEXT NOT NULL DEFAULT 'yellow' CHECK (color IN ('yellow', 'green', 'blue', 'pink')), -- of a highlight
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (kind = 'thought' OR (ebook_id IS NOT NULL AND position IS NOT NULL)),
  CHECK (kind <> 'highlight' OR quote IS NOT NULL),
  CHECK (kind <> 'thought' OR text IS NOT NULL)
);

-- postgres does not index foreign keys by itself, so I add them
CREATE INDEX idx_ebooks_user ON ebooks(user_id);
CREATE INDEX idx_notes_user ON notes(user_id);
CREATE INDEX idx_notes_ebook ON notes(ebook_id);

-- how long I read: one row = one book on one day, the seconds are added up
CREATE TABLE reading_days (
  user_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ebook_id INT NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
  day      DATE NOT NULL,                -- the reader's own date, not the server's
  seconds  INT NOT NULL CHECK (seconds > 0),
  PRIMARY KEY (user_id, ebook_id, day)
);
CREATE INDEX idx_reading_days_ebook ON reading_days(ebook_id);
