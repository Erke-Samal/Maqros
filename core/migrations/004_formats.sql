-- a new format needs no change of the table any more: the list is in the program (core/src/books.rs), here is only checked
-- that it can be a part of the name of a file. SQLite can't change a CHECK, so the table is made again
CREATE TABLE new_books (
  id         TEXT PRIMARY KEY,
  sha256     TEXT NOT NULL UNIQUE,
  file_name  TEXT NOT NULL,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  author     TEXT,
  format     TEXT NOT NULL CHECK (length(format) BETWEEN 1 AND 8 AND format NOT GLOB '*[^a-z0-9]*'),
  size_bytes INTEGER NOT NULL,
  favorite   INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  has_cover  INTEGER NOT NULL DEFAULT 0 CHECK (has_cover IN (0, 1)),
  anki_deck  INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  file       TEXT
) STRICT;
INSERT INTO new_books SELECT id, sha256, file_name, title, author, format, size_bytes, favorite, has_cover, anki_deck,
  created_at, updated_at, deleted_at, file FROM books;
DROP TABLE books;
ALTER TABLE new_books RENAME TO books;
