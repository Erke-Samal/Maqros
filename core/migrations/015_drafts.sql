-- what the reader writes in the app. the body is a document of the editor (client/src/writing), here it is only kept
CREATE TABLE drafts (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  author     TEXT NOT NULL,
  body       TEXT NOT NULL,    -- empty in a deleted one
  start      TEXT NOT NULL,    -- the first words, for the list
  words      INTEGER NOT NULL,
  book_id    TEXT,             -- the last book that was made of it. the book can be deleted
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;
