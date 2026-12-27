-- marks of a pen on a page that does not flow. a row is one stroke, so the strokes of two devices simply come together
CREATE TABLE ink (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id),
  page       INTEGER NOT NULL CHECK (page >= 0), -- the first one is 0
  color      TEXT NOT NULL,
  width      INTEGER NOT NULL,                   -- like the points: 10000 = the width of the page
  points     TEXT NOT NULL,                      -- "x y x y". empty in a deleted stroke
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;
CREATE INDEX ink_book ON ink(book_id) WHERE deleted_at IS NULL;
