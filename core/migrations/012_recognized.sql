-- words of a scan that this device has read from the pictures of its pages. another device can do it too, so they stay here
CREATE TABLE recognized (
  book_id  TEXT NOT NULL REFERENCES books(id),
  page     INTEGER NOT NULL CHECK (page >= 0), -- the first one is 0
  lang     TEXT NOT NULL,                      -- rus, kaz, eng. '' = a picture, or a page that has its own text
  lines    TEXT NOT NULL,                      -- [[[x, y, width, height, "word"], ...], ...], 10000 = the whole side of the page
  added_at INTEGER NOT NULL,
  PRIMARY KEY (book_id, page)
) STRICT, WITHOUT ROWID;
