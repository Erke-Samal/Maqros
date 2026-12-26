-- words to learn. the book can be deleted, the word stays
CREATE TABLE IF NOT EXISTS words (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ebook_id    INT REFERENCES ebooks(id) ON DELETE SET NULL,
  word        TEXT NOT NULL CHECK (length(word) BETWEEN 1 AND 100),
  lang        TEXT NOT NULL DEFAULT '',  -- 'en', '' = unknown
  translation TEXT,
  sentence    TEXT,
  position    TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS words_once ON words (user_id, lang, lower(word));
CREATE INDEX IF NOT EXISTS idx_words_ebook ON words(ebook_id)
