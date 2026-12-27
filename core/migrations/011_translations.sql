-- paragraphs that a translator has already translated, so they are not paid for twice. they stay on this device
CREATE TABLE translations (
  hash     BLOB PRIMARY KEY, -- of the language and the text
  text     TEXT NOT NULL,
  lang     TEXT NOT NULL,    -- of the original
  added_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
