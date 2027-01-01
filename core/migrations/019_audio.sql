-- books to listen to: parts and chapters are lists in json, the files are audio/<book>/001.mp3
CREATE TABLE audio (
  book_id    TEXT PRIMARY KEY REFERENCES books (id),
  seconds    REAL NOT NULL,
  narrator   TEXT,
  parts      TEXT NOT NULL,
  chapters   TEXT NOT NULL,
  speed      REAL NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
) STRICT;

-- how long each book was listened to on a day, beside reading_days
CREATE TABLE listening_days (
  book_id   TEXT NOT NULL REFERENCES books (id),
  day       TEXT NOT NULL,
  device_id TEXT NOT NULL,
  seconds   INTEGER NOT NULL,
  PRIMARY KEY (book_id, day, device_id)
) STRICT;
