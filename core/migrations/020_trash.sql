-- deleted notes, words and texts that can come back. like the books in the trash, only on this device
CREATE TABLE trash (
  kind       TEXT NOT NULL CHECK (kind IN ('note', 'word', 'draft')),
  id         TEXT NOT NULL,
  trashed_at INTEGER NOT NULL,
  body       TEXT,             -- of a draft: its own row is empty after it was deleted
  start      TEXT,
  PRIMARY KEY (kind, id)
) STRICT;
-- the trash keeps 14 days now, not 30. what is in it already was promised 30
UPDATE books SET trashed_at = trashed_at + 16 * 86400000 WHERE trashed_at IS NOT NULL;
